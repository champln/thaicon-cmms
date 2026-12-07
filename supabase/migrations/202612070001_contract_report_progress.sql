begin;

create table private.contract_report_progress_links (
 report_id text primary key references public.service_reports(id) on delete cascade,
 jobsite_id text not null references public.jobsites(id),
 contract_id uuid not null references public.maintenance_contracts(id),
 asset_id text not null,
 service_date date not null,
 cleaning_kind text not null check (cleaning_kind in ('major','minor')),
 linked_by uuid not null,
 linked_at timestamptz not null default now(),
 unique (contract_id, service_date, asset_id, cleaning_kind)
);
alter table private.contract_report_progress_links enable row level security;
revoke all on private.contract_report_progress_links from public,anon,authenticated;
create index contract_report_progress_links_site_month on private.contract_report_progress_links(jobsite_id,service_date);

create function public.link_contract_report_progress(p_site text,p_contract uuid,p_report text,p_version integer,p_kind text)
returns void language plpgsql security definer set search_path='' as $$
declare
 sr public.service_reports;
 contract public.maintenance_contracts;
begin
 if public.contract_reporting_ready() is not true or private.can_access_jobsite(p_site) is not true
  or coalesce(private.current_user_role()::text,'') not in ('admin','engineer') then
  raise exception 'Contract progress access denied' using errcode='42501';
 end if;
 if p_kind is null or p_kind not in ('major','minor') or p_version is null or p_contract is null then
  raise exception 'Invalid progress link' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_contract::text,1));
 select * into contract from public.maintenance_contracts where id=p_contract and jobsite_id=p_site;
 if not found then raise exception 'Contract not found' using errcode='P0002'; end if;
 select * into sr from public.service_reports where id=p_report and jobsite_id=p_site for update;
 if not found then raise exception 'Report not found' using errcode='P0002'; end if;
 if private.current_user_role()::text='engineer' and sr.created_by is distinct from auth.uid() then
  raise exception 'Report owner required' using errcode='42501';
 end if;
 if sr.version<>p_version or sr.status not in ('submitted','approved') or sr.quantity<>1
  or sr.service_date not between contract.starts_on and contract.ends_on
  or not exists(select 1 from public.contract_asset_memberships m where m.contract_id=p_contract
   and m.jobsite_id=p_site and m.asset_id=sr.asset_id) then
  raise exception 'Current eligible single-visit report required' using errcode='22023';
 end if;
 if exists(select 1 from private.contract_accepted_evidence e where e.jobsite_id=p_site and
   ((e.report_id=p_report and (e.contract_id<>p_contract or e.kind<>p_kind))
    or (e.report_id<>p_report and e.contract_id=p_contract and e.kind=p_kind and
        e.service_date=sr.service_date and e.asset_id=sr.asset_id))) then
  raise exception 'Conflicting receipt' using errcode='23505';
 end if;
 delete from private.contract_report_progress_links l where l.report_id=p_report
  and (l.asset_id,l.service_date) is distinct from (sr.asset_id,sr.service_date);
 insert into private.contract_report_progress_links(report_id,jobsite_id,contract_id,asset_id,service_date,cleaning_kind,linked_by)
 values(p_report,p_site,p_contract,sr.asset_id,sr.service_date,p_kind,auth.uid())
 on conflict (report_id) do nothing;
 if not exists(select 1 from private.contract_report_progress_links l where l.report_id=p_report
  and l.jobsite_id=p_site and l.contract_id=p_contract and l.cleaning_kind=p_kind) then
  raise exception 'Report already linked' using errcode='23505';
 end if;
end;
$$;

create function public.read_contract_report_progress(p_site text,p_month date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if public.contract_reporting_ready() is not true or private.can_access_jobsite(p_site) is not true then
  raise exception 'Contract progress access denied' using errcode='42501';
 end if;
 if p_month is null or extract(day from p_month)<>1 then
  raise exception 'Month start required' using errcode='22023';
 end if;
 return coalesce((
  select jsonb_agg(jsonb_build_object('reportId',l.report_id,'contractId',l.contract_id,'kind',l.cleaning_kind) order by l.report_id)
  from private.contract_report_progress_links l
  join public.service_reports sr on (sr.id,sr.jobsite_id,sr.asset_id,sr.service_date)=(l.report_id,l.jobsite_id,l.asset_id,l.service_date)
  join public.maintenance_contracts c on (c.id,c.jobsite_id)=(l.contract_id,l.jobsite_id)
  join public.contract_asset_memberships m on (m.contract_id,m.jobsite_id,m.asset_id)=(l.contract_id,l.jobsite_id,l.asset_id)
  where l.jobsite_id=p_site and l.service_date>=p_month and l.service_date<p_month+interval '1 month'
    and l.service_date between c.starts_on and c.ends_on and sr.status in ('submitted','approved') and sr.quantity=1
 ),'[]'::jsonb);
end;
$$;

create function private.check_contract_progress_receipt() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from private.contract_report_progress_links l where l.jobsite_id=new.jobsite_id and
   ((l.report_id=new.report_id and (l.asset_id,l.service_date)=(new.asset_id,new.service_date)
    and (l.contract_id<>new.contract_id or l.cleaning_kind<>new.kind))
   or (l.report_id<>new.report_id and (l.contract_id,l.asset_id,l.service_date,l.cleaning_kind)
      =(new.contract_id,new.asset_id,new.service_date,new.kind)))) then
  raise exception 'Receipt does not match the linked contract work' using errcode='23505';
 end if;
 return new;
end;
$$;
create trigger contract_receipt_progress_consistency before insert on private.contract_accepted_evidence
 for each row execute function private.check_contract_progress_receipt();

revoke all on function public.link_contract_report_progress(text,uuid,text,integer,text) from public,anon;
revoke all on function public.read_contract_report_progress(text,date) from public,anon;
revoke all on function private.check_contract_progress_receipt() from public,anon,authenticated;
grant execute on function public.link_contract_report_progress(text,uuid,text,integer,text) to authenticated;
grant execute on function public.read_contract_report_progress(text,date) to authenticated;

commit;
