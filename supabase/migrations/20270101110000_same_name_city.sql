-- 이름이 같은 다른 나라 도시도 건의·핀 생성이 되게 (규칙 R5). 전에는 미국 San Jose가 있으면 코스타리카 San Jose를 "이미 있어요"로 거절했음
--   건의: 가까운 곳(약 15km)이거나, 같은 나라에 같은 이름이 있을 때만 거절
--   승인: 운영자가 이어지는 이름(display_name)을 고칠 수 있음(p_link_name, 안 넘기면 건의된 그대로라 지금 화면도 그대로 됨). 그 이름이 이미 있으면 city_name_taken
--   shortcut: 글·채팅은 여전히 이름으로 이어짐, 도시 이름을 바꿔야 할 일이 생기면 도시 번호로 잇기
-- 되돌리기: drop function public.admin_handle_city_suggestion(uuid, boolean, text, text, text); 20270101010000의 두 함수를 다시 만들고 권한을 다시 줌
alter table public.city_suggestions drop constraint city_suggestions_user_id_display_name_key,
  add constraint city_suggestions_user_name_country_key unique (user_id, display_name, country_code);

create or replace function public.suggest_city(p_name text, p_lat float8, p_lng float8, p_country_code text, p_timezone text, p_currency_code text, p_names jsonb default '{}')
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_names jsonb;
begin
  if v_uid is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  if exists (select 1 from public.cities c where private.same_place(c.lat, c.lng, p_lat, p_lng) or (lower(c.display_name) = lower(p_name) and c.country_code = p_country_code)) then
    raise exception 'city_exists' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.city_suggestions s where s.user_id = v_uid and ((s.display_name = p_name and s.country_code = p_country_code) or private.same_place(s.lat, s.lng, p_lat, p_lng))) then
    raise exception 'already_suggested' using errcode = 'P0001';
  end if;
  -- shortcut: 처리된 건의는 지워져 세지 않음, 장난이 많아지면 횟수를 따로 셀 것
  if (select count(*) from public.city_suggestions s where s.user_id = v_uid and s.created_at > now() - interval '1 day') >= 3 then
    raise exception 'suggestion_limit' using errcode = 'P0001';
  end if;
  perform now() at time zone p_timezone; -- 모르는 시간대면 오류 (시계가 깨지지 않게)
  -- 보일 이름은 한국어·영어만, 60자까지 (운영자가 핀을 만들 때 고침)
  select coalesce(jsonb_object_agg(e.key, left(btrim(e.value #>> '{}'), 60)), '{}') into v_names
    from jsonb_each(case when jsonb_typeof(p_names) = 'object' then p_names else '{}' end) e
    where e.key in ('ko', 'en') and jsonb_typeof(e.value) = 'string' and btrim(e.value #>> '{}') <> '';
  insert into public.city_suggestions (user_id, display_name, names, lat, lng, country_code, timezone, currency_code)
    values (v_uid, p_name, v_names, p_lat, p_lng, p_country_code, p_timezone, p_currency_code);
end $$;

drop function public.admin_handle_city_suggestion(uuid, boolean, text, text);
create function public.admin_handle_city_suggestion(p_id uuid, p_approve boolean, p_name_en text default null, p_name_ko text default null, p_link_name text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.city_suggestions;
  v_link text;
begin
  if not private.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  select * into s from public.city_suggestions x where x.id = p_id for update;
  if not found then
    raise exception 'already_handled' using errcode = 'P0001';
  end if;
  if p_approve then
    if coalesce(btrim(p_name_en), '') = '' or coalesce(btrim(p_name_ko), '') = '' or char_length(p_name_en) > 60 or char_length(p_name_ko) > 60 then
      raise exception 'name_required' using errcode = 'P0001';
    end if;
    v_link := coalesce(nullif(btrim(p_link_name), ''), s.display_name);
    if exists (select 1 from public.cities c where private.same_place(c.lat, c.lng, s.lat, s.lng)) then
      raise exception 'city_exists' using errcode = 'P0001';
    end if;
    -- 글·채팅·방문은 이 이름(소문자)으로 이어지므로 어느 나라든 겹치면 안 됨: 운영자가 "San Jose (CR)"처럼 고쳐서 다시
    if exists (select 1 from public.cities c where lower(c.display_name) = lower(v_link)) then
      raise exception 'city_name_taken' using errcode = 'P0001';
    end if;
    insert into public.cities (name, display_name, names, lat, lng, timezone, country_code, currency_code, priority, is_official)
      values (regexp_replace(lower(v_link), '\s+', '-', 'g'), v_link,
        jsonb_build_object('en', btrim(p_name_en), 'ko', btrim(p_name_ko)), s.lat, s.lng, s.timezone, s.country_code, s.currency_code, 2, true);
  end if;
  delete from public.city_suggestions x
    where x.id = s.id or (x.country_code = s.country_code and (x.display_name = s.display_name or private.same_place(x.lat, x.lng, s.lat, s.lng)));
end $$;
revoke all on function public.admin_handle_city_suggestion(uuid, boolean, text, text, text) from public, anon;
grant execute on function public.admin_handle_city_suggestion(uuid, boolean, text, text, text) to authenticated;
