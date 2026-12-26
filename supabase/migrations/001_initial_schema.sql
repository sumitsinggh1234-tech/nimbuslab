begin;
create table tenants(id uuid primary key default gen_random_uuid(),name text not null,slug text unique not null,created_at timestamptz default now());
create table profiles(id uuid primary key references auth.users,email text not null unique,full_name text not null,role text check(role in ('admin','tenant')) not null,tenant_id uuid references tenants,check(role='admin' or tenant_id is not null));
create table hosts(id text primary key,name text unique not null,physical_cpu int not null,cpu_overcommit_ratio numeric not null,virtual_cpu int generated always as ((physical_cpu*cpu_overcommit_ratio)::int) stored,physical_ram_gb int not null,status text not null default 'Online' check(status in ('Online','Powered Off')),created_at timestamptz default now());
create table system_settings(id int primary key check(id=1),allocation_policy text not null check(allocation_policy in ('Best-Fit','First-Fit')),updated_at timestamptz default now());
create table virtual_machines(id uuid primary key default gen_random_uuid(),name text not null,tenant_id uuid not null references tenants,host_id text not null references hosts,vcpu int not null check(vcpu>0),ram_gb int not null check(ram_gb>0),os_image text not null,state text not null check(state in ('Running','Stopped','Terminated')),created_at timestamptz default now(),updated_at timestamptz default now());
create table vm_events(id bigint generated always as identity primary key,vm_id uuid references virtual_machines,tenant_id uuid references tenants,event_type text not null,prev_state text,new_state text,source_host text,dest_host text,reason text,metadata jsonb default '{}',occurred_at timestamptz default clock_timestamp());
create index on profiles(tenant_id);
create index on virtual_machines(tenant_id);
create index on virtual_machines(host_id,state);
create index on vm_events(tenant_id);
create index on vm_events(vm_id,occurred_at);
create view host_stats as select h.*,coalesce(sum(vcpu) filter(where state='Running'),0)::int used_cpu,coalesce(sum(ram_gb) filter(where state='Running'),0)::int used_ram,count(*) filter(where state='Running')::int running,count(*) filter(where state='Stopped')::int stopped from hosts h left join virtual_machines v on h.id=v.host_id group by h.id;
revoke all on host_stats from public,anon,authenticated;
grant select on host_stats to service_role;
create function my_admin() returns boolean language sql stable security definer set search_path=public,pg_temp as $$select exists(select from profiles where id=auth.uid() and role='admin')$$;
create function my_tenant() returns uuid language sql stable security definer set search_path=public,pg_temp as $$select tenant_id from profiles where id=auth.uid()$$;
do $$declare t text;begin
foreach t in array array['tenants','profiles','hosts','system_settings','virtual_machines','vm_events'] loop
execute format('alter table %I enable row level security',t);
execute format('revoke all on %I from public,anon,authenticated',t);
execute format('grant select on %I to authenticated',t);
execute format('grant all on %I to service_role',t);
end loop;end$$;
create policy members on tenants for select using(my_admin() or id=my_tenant());
create policy self on profiles for select using(my_admin() or id=auth.uid());
create policy machines on virtual_machines for select using(my_admin() or tenant_id=my_tenant());
create policy history on vm_events for select using(my_admin() or tenant_id=my_tenant());
create policy settings on system_settings for select using(auth.uid() is not null);
create policy nodes on hosts for select using(auth.uid() is not null);

-- Serialize changes across this four-node simulator. Read a fresh snapshot after locking.
create function lock_cluster() returns void language plpgsql as $$begin
perform id from hosts order by id for update;
end$$;
create function pick_host(c int,r int,preferred text default null) returns text language plpgsql as $$
declare choice text;begin
select h.id into choice from host_stats h cross join system_settings s
where status='Online' and virtual_cpu-used_cpu>=c and physical_ram_gb-used_ram>=r
order by (h.id=preferred) desc nulls last,
case when allocation_policy='Best-Fit' then (virtual_cpu-used_cpu-c)::numeric/virtual_cpu+(physical_ram_gb-used_ram-r)::numeric/physical_ram_gb end,h.id limit 1;
if choice is null then
 if not exists(select from host_stats where status='Online') then raise exception 'No online hosts.';
 elsif not exists(select from host_stats where status='Online' and virtual_cpu-used_cpu>=c) then raise exception 'No host has % free vCPU.',c;
 elsif not exists(select from host_stats where status='Online' and physical_ram_gb-used_ram>=r) then raise exception 'No host has % GB free RAM.',r;
 else raise exception 'No single online host has both requested resources.';end if;
end if;return choice;end$$;
create function rpc_allocate_vm(t uuid,n text,c int,r int,image text) returns virtual_machines language plpgsql as $$
declare v virtual_machines;h text;begin
perform lock_cluster(); h:=pick_host(c,r);
insert into virtual_machines(tenant_id,name,vcpu,ram_gb,os_image,state,host_id) values(t,n,c,r,image,'Running',h) returning * into v;
insert into vm_events(vm_id,tenant_id,event_type,new_state,dest_host,reason) select v.id,t,'VM_CREATED',v.state,h,allocation_policy||' selected '||h from system_settings;
return v;end$$;
create function rpc_transition_vm(machine uuid,action text,owner_id uuid) returns virtual_machines language plpgsql as $$
declare v virtual_machines;old virtual_machines;target text;ev text;begin
perform lock_cluster();
select * into strict old from virtual_machines where id=machine and (owner_id is null or tenant_id=owner_id) for update;
target:=old.host_id;
if action='stop' and old.state='Running' then ev:='STOPPED';
elsif action='terminate' and old.state<>'Terminated' then ev:='TERMINATED';
elsif (action='start' and old.state='Stopped') or (action='restart' and old.state<>'Terminated') then
 if old.state='Stopped' then target:=pick_host(old.vcpu,old.ram_gb,target);end if;
 ev:=case when action='start' then 'STARTED' else 'RESTARTED' end;
else raise exception 'Cannot % a % VM.',action,old.state;end if;
update virtual_machines set state=case ev when 'STOPPED' then 'Stopped' when 'TERMINATED' then 'Terminated' else 'Running' end,host_id=target,updated_at=clock_timestamp() where id=machine returning * into v;
insert into vm_events(vm_id,tenant_id,event_type,prev_state,new_state,source_host,dest_host,reason) values(machine,v.tenant_id,'VM_'||ev,old.state,v.state,old.host_id,target,case when target<>old.host_id then 'Automatically moved to available capacity' else action end);
return v;end$$;
create function rpc_migrate_vm(machine uuid,target text) returns virtual_machines language plpgsql as $$
declare v virtual_machines;src text;h host_stats;begin
perform lock_cluster();
select * into strict v from virtual_machines where id=machine for update;
if v.state<>'Running' or v.host_id=target then raise exception 'Select a running VM and a different host.';end if;
select * into strict h from host_stats where id=target;
if h.status<>'Online' then raise exception 'Destination is powered off.';end if;
if h.virtual_cpu-h.used_cpu<v.vcpu then raise exception 'Destination has only % free vCPU.',h.virtual_cpu-h.used_cpu;end if;
if h.physical_ram_gb-h.used_ram<v.ram_gb then raise exception 'Destination has only % GB free RAM.',h.physical_ram_gb-h.used_ram;end if;
src:=v.host_id;
update virtual_machines set host_id=target,updated_at=clock_timestamp() where id=machine returning * into v;
insert into vm_events(vm_id,tenant_id,event_type,prev_state,new_state,source_host,dest_host,reason) values(machine,v.tenant_id,'VM_MIGRATED',v.state,v.state,src,target,'Live migration');
return v;end$$;
create function rpc_set_host_power(target text,power text) returns void language plpgsql as $$begin
perform lock_cluster();
if power='Powered Off' and exists(select from virtual_machines where host_id=target and state in ('Running','Stopped')) then raise exception 'Only empty hosts can change power.';end if;
update hosts set status=power where id=target and status<>power;
if not found then raise exception 'Invalid host or unchanged power.';end if;
insert into vm_events(event_type,dest_host,reason) values('HOST_POWER',target,power);
end$$;
create function rpc_policy(policy text) returns void language plpgsql as $$begin
perform lock_cluster();
update system_settings set allocation_policy=policy,updated_at=clock_timestamp() where id=1;
insert into vm_events(event_type,reason) values('POLICY_CHANGED',policy);
end$$;
create function rpc_tenant(n text) returns tenants language plpgsql as $$
declare t tenants;begin
insert into tenants(name,slug) values(n,regexp_replace(lower(n),'[^a-z0-9]+','-','g')) returning * into t;
insert into vm_events(event_type,tenant_id,reason) values('TENANT_CREATED',t.id,t.name);
return t;end$$;
do $$declare fn regprocedure;begin
for fn in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and (proname like 'rpc_%' or proname in ('lock_cluster','pick_host')) loop
execute format('revoke execute on function %s from public,anon,authenticated',fn);
execute format('grant execute on function %s to service_role',fn);
end loop;end$$;
commit;
