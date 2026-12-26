begin;
create table utilization_snapshots(id bigint generated always as identity primary key,host_id text references hosts,cpu int,ram int,status text,recorded_at timestamptz default statement_timestamp());
create table scaling_groups(id uuid primary key default gen_random_uuid(),tenant_id uuid references tenants not null,name text not null,threshold int not null check(threshold between 1 and 100),template jsonb not null,last_cpu numeric,updated_at timestamptz default now());
alter table virtual_machines add column group_id uuid references scaling_groups;
alter table utilization_snapshots enable row level security;
alter table scaling_groups enable row level security;
revoke all on utilization_snapshots,scaling_groups from public,anon,authenticated;
grant select on utilization_snapshots,scaling_groups to authenticated;
grant all on utilization_snapshots,scaling_groups to service_role;
grant usage,select on sequence utilization_snapshots_id_seq,vm_events_id_seq to service_role;
create policy snapshot_access on utilization_snapshots for select using(auth.uid() is not null);
create policy group_access on scaling_groups for select using(my_admin() or tenant_id=my_tenant());
create function snapshot_nodes() returns trigger language plpgsql as $$begin
insert into utilization_snapshots(host_id,cpu,ram,status) select id,used_cpu,used_ram,status from host_stats order by id;
return new;
end$$;
create trigger sample after insert on vm_events for each row execute function snapshot_nodes();
insert into utilization_snapshots(host_id,cpu,ram,status) select id,used_cpu,used_ram,status from host_stats order by id;
create function rpc_consolidate_hosts() returns jsonb language plpgsql as $$
declare
 v record; h text; moves int:=0; off_count int; before_count int;
 plan jsonb:='{}'; cpus jsonb:='{}'; memory jsonb:='{}'; used text[]:='{}';first_host text;
begin
 perform lock_cluster();
 select min(id),count(*) filter(where status='Online') into first_host,before_count from hosts;
 -- First fit decreasing by dominant normalized demand. Plan all assignments before moving.
 for v in select * from virtual_machines where state='Running'
 order by greatest(vcpu::numeric/(select max(virtual_cpu) from hosts),ram_gb::numeric/(select max(physical_ram_gb) from hosts)) desc,vcpu desc,id loop
 select id into h from hosts where status='Online'
 and coalesce((cpus->>id)::int,0)+v.vcpu<=virtual_cpu and coalesce((memory->>id)::int,0)+v.ram_gb<=physical_ram_gb order by id limit 1;
 if h is null then raise exception 'Packing failed. Original placements preserved.';end if;
 cpus:=cpus||jsonb_build_object(h,coalesce((cpus->>h)::int,0)+v.vcpu);
 memory:=memory||jsonb_build_object(h,coalesce((memory->>h)::int,0)+v.ram_gb);
 plan:=plan||jsonb_build_object(v.id::text,h);
 if not h=any(used) then used:=array_append(used,h);end if;
 end loop;
 if cardinality(used)=0 then used:=array[first_host];end if;
 -- Apply the entire packing as a single set; no intermediate capacity is visible.
 with changed as materialized (select id,tenant_id,host_id,plan->>id::text as target from virtual_machines where state='Running' and host_id<>plan->>id::text),
 moved as (update virtual_machines m set host_id=x.target,updated_at=clock_timestamp() from changed x where m.id=x.id returning m.id)
 insert into vm_events(vm_id,tenant_id,event_type,prev_state,new_state,source_host,dest_host,reason)
 select id,tenant_id,'VM_MIGRATED','Running','Running',host_id,target,'Consolidation' from changed join moved using(id);
 get diagnostics moves=row_count;
 with changed as (update hosts set status=case when id=any(used) then 'Online' else 'Powered Off' end
 where (status='Online')<>(id=any(used)) returning id,status)
 insert into vm_events(event_type,dest_host,reason) select 'HOST_POWER',id,status from changed;
 off_count:=greatest(0,before_count-cardinality(used));
 insert into vm_events(event_type,reason) values('CONSOLIDATED',moves||' moved, '||off_count||' net hosts saved');
 return jsonb_build_object('moves',moves,'saved',off_count);
end$$;
create function rpc_group(spec jsonb) returns scaling_groups language plpgsql as $$
declare g scaling_groups;begin
insert into scaling_groups(tenant_id,name,threshold,template) values((spec->>'tenant_id')::uuid,spec->>'name',(spec->>'threshold')::int,spec) returning * into g;
insert into vm_events(tenant_id,event_type,reason) values(g.tenant_id,'GROUP_CREATED',g.name);
return g;end$$;
create function rpc_evaluate(gid uuid) returns jsonb language plpgsql as $$
declare g scaling_groups;load numeric;v virtual_machines;begin
perform lock_cluster();
select * into strict g from scaling_groups where id=gid for update;
-- In this simulator CPU utilization means reserved vCPU over online capacity.
select round(avg(used_cpu::numeric*100/virtual_cpu),2) into load from host_stats where status='Online';
if load is null then raise exception 'No online hosts.';end if;
update scaling_groups set last_cpu=load,updated_at=clock_timestamp() where id=gid;
if load>g.threshold then
select * into v from rpc_allocate_vm(g.tenant_id,g.name||'-'||substr(gen_random_uuid()::text,1,6),(g.template->>'vcpu')::int,(g.template->>'ram_gb')::int,g.template->>'os_image');
update virtual_machines set group_id=gid where id=v.id;
end if;
insert into vm_events(tenant_id,event_type,reason) values(g.tenant_id,'GROUP_EVALUATED',g.name||' at '||load||'%: '||coalesce(v.name,'no change'));
return jsonb_build_object('cpu',load,'launched',v.name);
end$$;
revoke all on function snapshot_nodes(),rpc_consolidate_hosts(),rpc_group(jsonb),rpc_evaluate(uuid) from public,anon,authenticated;
grant execute on function snapshot_nodes(),rpc_consolidate_hosts(),rpc_group(jsonb),rpc_evaluate(uuid) to service_role;
commit;
