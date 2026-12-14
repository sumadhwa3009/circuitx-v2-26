-- "partial" = money received but short. Safe to run more than once. Back up first.
alter table public.fee_payments drop constraint if exists fee_payments_status_check;
alter table public.fee_payments add constraint fee_payments_status_check
  check (status in ('pending', 'approved', 'rejected', 'partial'));

-- repair old short payments: rejected amount + (balance due OR balance paid) = standard fee
update public.fee_payments set status = 'partial' where id in (
  select distinct on (r.team_id) r.id
  from public.fee_payments r
  join public.participant_teams t on t.id = r.team_id
  join public.payment_settings s on s.key = 'fee_payment'
  where r.status = 'rejected'
    and not exists (select 1 from public.fee_payments x where x.team_id = r.team_id and x.status = 'partial')
    and (t.fee_due + r.amount = s.standard_amount
      or exists (select 1 from public.fee_payments b where b.team_id = r.team_id
                 and b.status in ('pending', 'approved') and b.amount + r.amount = s.standard_amount))
  order by r.team_id, r.created_at desc
);

create or replace function public.review_payment(p_id uuid, p_action text, p_reason text default null, p_due int default null)
returns void
language plpgsql security invoker set search_path = '' as $$
declare pay public.fee_payments%rowtype; v_me text := coalesce(auth.jwt()->>'email', 'unknown');
  v_reason text := nullif(btrim(coalesce(p_reason, '')), ''); v_due int := p_due;
begin
  if not public.has_permission('participants.manage') then raise exception 'not allowed'; end if;
  select * into pay from public.fee_payments where id = p_id for update;
  if not found then raise exception 'pay_missing'; end if;

  if p_action = 'approve' then
    if pay.status <> 'pending' then raise exception 'pay_state'; end if;
    update public.fee_payments set status = 'approved', review_note = null, reviewed_by = v_me, reviewed_at = now() where id = p_id;
    update public.participant_teams set fee_status = 'paid', fee_due = null where id = pay.team_id;
    update public.participant_teams set status = 'confirmed' where id = pay.team_id and status = 'shortlisted';
    if pay.concession and pay.ieee_participant_id is not null then
      update public.participants set ieee_member = true where id = pay.ieee_participant_id;
    end if;

  elsif p_action = 'reject' then
    if pay.status <> 'pending' then raise exception 'pay_state'; end if;
    if v_reason is null or char_length(v_reason) < 3 or char_length(v_reason) > 300 then raise exception 'pay_reason'; end if;
    if p_due is not null and (p_due < 1 or p_due > 5000) then raise exception 'pay_due'; end if;
    -- a rejected balance payment must not push the team back to the full fee
    if v_due is null and exists (select 1 from public.fee_payments where team_id = pay.team_id and status = 'partial') then
      v_due := pay.amount;
    end if;
    update public.fee_payments set status = case when p_due is null then 'rejected' else 'partial' end,
      review_note = v_reason, reviewed_by = v_me, reviewed_at = now() where id = p_id;
    update public.participant_teams set fee_due = v_due, fee_status = 'pending' where id = pay.team_id;

  elsif p_action = 'reopen' then
    if pay.status = 'pending' then raise exception 'pay_state'; end if;
    update public.fee_payments set status = 'pending', review_note = null, reviewed_by = null, reviewed_at = null where id = p_id;
    if pay.status = 'approved' then
      update public.participant_teams set fee_status = 'pending' where id = pay.team_id;
      update public.participant_teams set status = 'shortlisted' where id = pay.team_id and status = 'confirmed';
      if pay.ieee_participant_id is not null then update public.participants set ieee_member = null where id = pay.ieee_participant_id; end if;
    else
      update public.participant_teams set fee_due = null where id = pay.team_id;
    end if;
  else
    raise exception 'bad action';
  end if;

  insert into public.audit_log (actor_email, action, entity, entity_id, details)
  values (v_me, 'payments.' || p_action, 'fee_payments', p_id::text, jsonb_build_object('reason', v_reason, 'due', v_due));
end $$;
