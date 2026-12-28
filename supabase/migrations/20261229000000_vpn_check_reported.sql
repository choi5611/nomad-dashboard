-- 신고된 계정만 접속 IP의 VPN·프록시·호스팅·Tor·익명 여부와 기기 시간대 나라를 확인한다 (C28 #5, D-89)
--   신고가 들어오면(trg_queue_vpn_check) 신고된 계정을 private.vpn_check_queue에 넣음 (7일 안에 확인했으면 안 넣음)
--   그 사람이 다음에 refresh_my_country를 부르면(1시간 제한을 지난 조회 때) IPLocate에 그 요청 IP를 한 번 묻고 예/아니오만 남김
--   IP·시간대 문자열은 저장하지 않음 (시간대는 나라로 바꿔 IP의 나라와 비교만). 키는 Vault(iplocate_api_key, CI가 GitHub secret에서 넣음)
--   하루 900번까지(IPLocate 무료 1,000번, UTC 0시 초기화라 날짜도 UTC). 키·확장 없음·실패·시간 초과(2초)·한도면 조용히 다음에 다시
--   화면에는 profiles.country_uncertain(접속 국가가 정확하지 않을 수 있음)만 보임. 결과 표는 API로 안 보이는 private 스키마
-- shortcut: 앱(nomad-app)은 refresh_my_country를 부르지 않아 앱만 쓰는 사람은 확인되지 않음, 앱이 부르게 되면 시간대도 넘길 것
--
-- 되돌리기:
--   drop trigger trg_queue_vpn_check on public.reports; drop function private.queue_vpn_check();
--   drop function public.refresh_my_country(text), private.check_reported_ip(uuid, inet, text), private.zone_country(text), private.vpn_check_starts_at();
--   drop table private.vpn_check_queue, private.vpn_check_usage; alter table public.profiles drop column country_uncertain;
--   refresh_my_country()는 20261224100000 본문으로 다시 만들고 revoke all ... from public, anon; grant execute ... to authenticated
--   Vault의 iplocate_api_key는 대시보드 Vault 화면에서 지움 (CI의 'Sync IPLocate key to Vault' 단계도 같이 지울 것)

-- 사용자는 못 씀 (profiles는 칸 단위 UPDATE·INSERT 권한만 있어 새 칸은 원래 못 씀), 모두 읽을 수 있음 (국기 옆 안내)
alter table public.profiles add column country_uncertain boolean not null default false;

create table private.vpn_check_queue (
  user_id uuid primary key references auth.users (id) on delete cascade,
  reported_at timestamptz not null, -- 확인을 기다리는 가장 이른 신고 시각 (checked_at보다 뒤면 확인 대기)
  checked_at timestamptz,
  suspicious boolean,
  is_vpn boolean,
  is_proxy boolean,
  is_hosting boolean,
  tz_mismatch boolean -- 기기 시간대의 나라 ≠ IP의 나라 (시간대가 없거나 모르는 시간대면 null)
);
create table private.vpn_check_usage (
  day date primary key, -- UTC 날짜 (IPLocate 한도가 UTC 0시에 초기화)
  count int not null
);

-- 신고된 계정을 확인 대기로. 확인 대기 중이면 가장 이른 신고 시각 그대로, 7일 안에 확인했으면 아무것도 안 함
-- 신고를 막지 않게: 없는 사용자(서비스 키로 넣은 신고 등)는 건너뜀
create function private.queue_vpn_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.vpn_check_queue as q (user_id, reported_at)
    select new.target_user_id, now() where exists (select 1 from auth.users u where u.id = new.target_user_id)
  on conflict (user_id) do update set reported_at = excluded.reported_at
    where q.reported_at <= q.checked_at and q.checked_at < now() - interval '7 days';
  return null;
end $$;
revoke all on function private.queue_vpn_check() from public, anon, authenticated;
-- after: fill_report·fill_city_report(before)가 작성자(target_user_id)를 채운 뒤
create trigger trg_queue_vpn_check after insert on public.reports
  for each row when (new.target_user_id is not null) execute function private.queue_vpn_check();

-- IANA 시간대 → 두 글자 나라 코드. tzdata 2026c zone.tab(시간대마다 나라 하나) 418개 + 브라우저(ICU)가 돌려주는 옛 이름 19개(Asia/Calcutta 등)
-- 모르는 시간대·UTC·null은 null. 만든 명령 (macOS /usr/share/zoneinfo, Node 24 ICU 78):
--   node -e 'const r=require("fs").readFileSync("/usr/share/zoneinfo/zone.tab","utf8").split("\n").filter(l=>/^[A-Z]/.test(l)).map(l=>l.split("\t"));const m=new Map(r.map(([c,,z])=>[z,c]));for(const[c,,z]of r)m.set(new Intl.DateTimeFormat("en",{timeZone:z}).resolvedOptions().timeZone,c);const e=[...m].sort((a,b)=>a[0]<b[0]?-1:1).map(([z,c])=>`(${"\x27"+z+"\x27"},${"\x27"+c+"\x27"})`);for(let i=0;i<e.length;i+=6)console.log("    "+e.slice(i,i+6).join(", ")+(i+6<e.length?",":""))'
-- 표가 아니라 함수: CI DB 테스트는 운영 스키마만(데이터 없이) 받아 표면 비어 있게 됨
create function private.zone_country(p_zone text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select v.c from (values
    ('Africa/Abidjan','CI'), ('Africa/Accra','GH'), ('Africa/Addis_Ababa','ET'), ('Africa/Algiers','DZ'), ('Africa/Asmara','ER'), ('Africa/Asmera','ER'),
    ('Africa/Bamako','ML'), ('Africa/Bangui','CF'), ('Africa/Banjul','GM'), ('Africa/Bissau','GW'), ('Africa/Blantyre','MW'), ('Africa/Brazzaville','CG'),
    ('Africa/Bujumbura','BI'), ('Africa/Cairo','EG'), ('Africa/Casablanca','MA'), ('Africa/Ceuta','ES'), ('Africa/Conakry','GN'), ('Africa/Dakar','SN'),
    ('Africa/Dar_es_Salaam','TZ'), ('Africa/Djibouti','DJ'), ('Africa/Douala','CM'), ('Africa/El_Aaiun','EH'), ('Africa/Freetown','SL'), ('Africa/Gaborone','BW'),
    ('Africa/Harare','ZW'), ('Africa/Johannesburg','ZA'), ('Africa/Juba','SS'), ('Africa/Kampala','UG'), ('Africa/Khartoum','SD'), ('Africa/Kigali','RW'),
    ('Africa/Kinshasa','CD'), ('Africa/Lagos','NG'), ('Africa/Libreville','GA'), ('Africa/Lome','TG'), ('Africa/Luanda','AO'), ('Africa/Lubumbashi','CD'),
    ('Africa/Lusaka','ZM'), ('Africa/Malabo','GQ'), ('Africa/Maputo','MZ'), ('Africa/Maseru','LS'), ('Africa/Mbabane','SZ'), ('Africa/Mogadishu','SO'),
    ('Africa/Monrovia','LR'), ('Africa/Nairobi','KE'), ('Africa/Ndjamena','TD'), ('Africa/Niamey','NE'), ('Africa/Nouakchott','MR'), ('Africa/Ouagadougou','BF'),
    ('Africa/Porto-Novo','BJ'), ('Africa/Sao_Tome','ST'), ('Africa/Tripoli','LY'), ('Africa/Tunis','TN'), ('Africa/Windhoek','NA'), ('America/Adak','US'),
    ('America/Anchorage','US'), ('America/Anguilla','AI'), ('America/Antigua','AG'), ('America/Araguaina','BR'), ('America/Argentina/Buenos_Aires','AR'), ('America/Argentina/Catamarca','AR'),
    ('America/Argentina/Cordoba','AR'), ('America/Argentina/Jujuy','AR'), ('America/Argentina/La_Rioja','AR'), ('America/Argentina/Mendoza','AR'), ('America/Argentina/Rio_Gallegos','AR'), ('America/Argentina/Salta','AR'),
    ('America/Argentina/San_Juan','AR'), ('America/Argentina/San_Luis','AR'), ('America/Argentina/Tucuman','AR'), ('America/Argentina/Ushuaia','AR'), ('America/Aruba','AW'), ('America/Asuncion','PY'),
    ('America/Atikokan','CA'), ('America/Bahia','BR'), ('America/Bahia_Banderas','MX'), ('America/Barbados','BB'), ('America/Belem','BR'), ('America/Belize','BZ'),
    ('America/Blanc-Sablon','CA'), ('America/Boa_Vista','BR'), ('America/Bogota','CO'), ('America/Boise','US'), ('America/Buenos_Aires','AR'), ('America/Cambridge_Bay','CA'),
    ('America/Campo_Grande','BR'), ('America/Cancun','MX'), ('America/Caracas','VE'), ('America/Catamarca','AR'), ('America/Cayenne','GF'), ('America/Cayman','KY'),
    ('America/Chicago','US'), ('America/Chihuahua','MX'), ('America/Ciudad_Juarez','MX'), ('America/Coral_Harbour','CA'), ('America/Cordoba','AR'), ('America/Costa_Rica','CR'),
    ('America/Coyhaique','CL'), ('America/Creston','CA'), ('America/Cuiaba','BR'), ('America/Curacao','CW'), ('America/Danmarkshavn','GL'), ('America/Dawson','CA'),
    ('America/Dawson_Creek','CA'), ('America/Denver','US'), ('America/Detroit','US'), ('America/Dominica','DM'), ('America/Edmonton','CA'), ('America/Eirunepe','BR'),
    ('America/El_Salvador','SV'), ('America/Fort_Nelson','CA'), ('America/Fortaleza','BR'), ('America/Glace_Bay','CA'), ('America/Godthab','GL'), ('America/Goose_Bay','CA'),
    ('America/Grand_Turk','TC'), ('America/Grenada','GD'), ('America/Guadeloupe','GP'), ('America/Guatemala','GT'), ('America/Guayaquil','EC'), ('America/Guyana','GY'),
    ('America/Halifax','CA'), ('America/Havana','CU'), ('America/Hermosillo','MX'), ('America/Indiana/Indianapolis','US'), ('America/Indiana/Knox','US'), ('America/Indiana/Marengo','US'),
    ('America/Indiana/Petersburg','US'), ('America/Indiana/Tell_City','US'), ('America/Indiana/Vevay','US'), ('America/Indiana/Vincennes','US'), ('America/Indiana/Winamac','US'), ('America/Indianapolis','US'),
    ('America/Inuvik','CA'), ('America/Iqaluit','CA'), ('America/Jamaica','JM'), ('America/Jujuy','AR'), ('America/Juneau','US'), ('America/Kentucky/Louisville','US'),
    ('America/Kentucky/Monticello','US'), ('America/Kralendijk','BQ'), ('America/La_Paz','BO'), ('America/Lima','PE'), ('America/Los_Angeles','US'), ('America/Louisville','US'),
    ('America/Lower_Princes','SX'), ('America/Maceio','BR'), ('America/Managua','NI'), ('America/Manaus','BR'), ('America/Marigot','MF'), ('America/Martinique','MQ'),
    ('America/Matamoros','MX'), ('America/Mazatlan','MX'), ('America/Mendoza','AR'), ('America/Menominee','US'), ('America/Merida','MX'), ('America/Metlakatla','US'),
    ('America/Mexico_City','MX'), ('America/Miquelon','PM'), ('America/Moncton','CA'), ('America/Monterrey','MX'), ('America/Montevideo','UY'), ('America/Montserrat','MS'),
    ('America/Nassau','BS'), ('America/New_York','US'), ('America/Nome','US'), ('America/Noronha','BR'), ('America/North_Dakota/Beulah','US'), ('America/North_Dakota/Center','US'),
    ('America/North_Dakota/New_Salem','US'), ('America/Nuuk','GL'), ('America/Ojinaga','MX'), ('America/Panama','PA'), ('America/Paramaribo','SR'), ('America/Phoenix','US'),
    ('America/Port-au-Prince','HT'), ('America/Port_of_Spain','TT'), ('America/Porto_Velho','BR'), ('America/Puerto_Rico','PR'), ('America/Punta_Arenas','CL'), ('America/Rankin_Inlet','CA'),
    ('America/Recife','BR'), ('America/Regina','CA'), ('America/Resolute','CA'), ('America/Rio_Branco','BR'), ('America/Santarem','BR'), ('America/Santiago','CL'),
    ('America/Santo_Domingo','DO'), ('America/Sao_Paulo','BR'), ('America/Scoresbysund','GL'), ('America/Sitka','US'), ('America/St_Barthelemy','BL'), ('America/St_Johns','CA'),
    ('America/St_Kitts','KN'), ('America/St_Lucia','LC'), ('America/St_Thomas','VI'), ('America/St_Vincent','VC'), ('America/Swift_Current','CA'), ('America/Tegucigalpa','HN'),
    ('America/Thule','GL'), ('America/Tijuana','MX'), ('America/Toronto','CA'), ('America/Tortola','VG'), ('America/Vancouver','CA'), ('America/Whitehorse','CA'),
    ('America/Winnipeg','CA'), ('America/Yakutat','US'), ('Antarctica/Casey','AQ'), ('Antarctica/Davis','AQ'), ('Antarctica/DumontDUrville','AQ'), ('Antarctica/Macquarie','AU'),
    ('Antarctica/Mawson','AQ'), ('Antarctica/McMurdo','AQ'), ('Antarctica/Palmer','AQ'), ('Antarctica/Rothera','AQ'), ('Antarctica/Syowa','AQ'), ('Antarctica/Troll','AQ'),
    ('Antarctica/Vostok','AQ'), ('Arctic/Longyearbyen','SJ'), ('Asia/Aden','YE'), ('Asia/Almaty','KZ'), ('Asia/Amman','JO'), ('Asia/Anadyr','RU'),
    ('Asia/Aqtau','KZ'), ('Asia/Aqtobe','KZ'), ('Asia/Ashgabat','TM'), ('Asia/Atyrau','KZ'), ('Asia/Baghdad','IQ'), ('Asia/Bahrain','BH'),
    ('Asia/Baku','AZ'), ('Asia/Bangkok','TH'), ('Asia/Barnaul','RU'), ('Asia/Beirut','LB'), ('Asia/Bishkek','KG'), ('Asia/Brunei','BN'),
    ('Asia/Calcutta','IN'), ('Asia/Chita','RU'), ('Asia/Colombo','LK'), ('Asia/Damascus','SY'), ('Asia/Dhaka','BD'), ('Asia/Dili','TL'),
    ('Asia/Dubai','AE'), ('Asia/Dushanbe','TJ'), ('Asia/Famagusta','CY'), ('Asia/Gaza','PS'), ('Asia/Hebron','PS'), ('Asia/Ho_Chi_Minh','VN'),
    ('Asia/Hong_Kong','HK'), ('Asia/Hovd','MN'), ('Asia/Irkutsk','RU'), ('Asia/Jakarta','ID'), ('Asia/Jayapura','ID'), ('Asia/Jerusalem','IL'),
    ('Asia/Kabul','AF'), ('Asia/Kamchatka','RU'), ('Asia/Karachi','PK'), ('Asia/Kathmandu','NP'), ('Asia/Katmandu','NP'), ('Asia/Khandyga','RU'),
    ('Asia/Kolkata','IN'), ('Asia/Krasnoyarsk','RU'), ('Asia/Kuala_Lumpur','MY'), ('Asia/Kuching','MY'), ('Asia/Kuwait','KW'), ('Asia/Macau','MO'),
    ('Asia/Magadan','RU'), ('Asia/Makassar','ID'), ('Asia/Manila','PH'), ('Asia/Muscat','OM'), ('Asia/Nicosia','CY'), ('Asia/Novokuznetsk','RU'),
    ('Asia/Novosibirsk','RU'), ('Asia/Omsk','RU'), ('Asia/Oral','KZ'), ('Asia/Phnom_Penh','KH'), ('Asia/Pontianak','ID'), ('Asia/Pyongyang','KP'),
    ('Asia/Qatar','QA'), ('Asia/Qostanay','KZ'), ('Asia/Qyzylorda','KZ'), ('Asia/Rangoon','MM'), ('Asia/Riyadh','SA'), ('Asia/Saigon','VN'),
    ('Asia/Sakhalin','RU'), ('Asia/Samarkand','UZ'), ('Asia/Seoul','KR'), ('Asia/Shanghai','CN'), ('Asia/Singapore','SG'), ('Asia/Srednekolymsk','RU'),
    ('Asia/Taipei','TW'), ('Asia/Tashkent','UZ'), ('Asia/Tbilisi','GE'), ('Asia/Tehran','IR'), ('Asia/Thimphu','BT'), ('Asia/Tokyo','JP'),
    ('Asia/Tomsk','RU'), ('Asia/Ulaanbaatar','MN'), ('Asia/Urumqi','CN'), ('Asia/Ust-Nera','RU'), ('Asia/Vientiane','LA'), ('Asia/Vladivostok','RU'),
    ('Asia/Yakutsk','RU'), ('Asia/Yangon','MM'), ('Asia/Yekaterinburg','RU'), ('Asia/Yerevan','AM'), ('Atlantic/Azores','PT'), ('Atlantic/Bermuda','BM'),
    ('Atlantic/Canary','ES'), ('Atlantic/Cape_Verde','CV'), ('Atlantic/Faeroe','FO'), ('Atlantic/Faroe','FO'), ('Atlantic/Madeira','PT'), ('Atlantic/Reykjavik','IS'),
    ('Atlantic/South_Georgia','GS'), ('Atlantic/St_Helena','SH'), ('Atlantic/Stanley','FK'), ('Australia/Adelaide','AU'), ('Australia/Brisbane','AU'), ('Australia/Broken_Hill','AU'),
    ('Australia/Darwin','AU'), ('Australia/Eucla','AU'), ('Australia/Hobart','AU'), ('Australia/Lindeman','AU'), ('Australia/Lord_Howe','AU'), ('Australia/Melbourne','AU'),
    ('Australia/Perth','AU'), ('Australia/Sydney','AU'), ('Europe/Amsterdam','NL'), ('Europe/Andorra','AD'), ('Europe/Astrakhan','RU'), ('Europe/Athens','GR'),
    ('Europe/Belgrade','RS'), ('Europe/Berlin','DE'), ('Europe/Bratislava','SK'), ('Europe/Brussels','BE'), ('Europe/Bucharest','RO'), ('Europe/Budapest','HU'),
    ('Europe/Busingen','DE'), ('Europe/Chisinau','MD'), ('Europe/Copenhagen','DK'), ('Europe/Dublin','IE'), ('Europe/Gibraltar','GI'), ('Europe/Guernsey','GG'),
    ('Europe/Helsinki','FI'), ('Europe/Isle_of_Man','IM'), ('Europe/Istanbul','TR'), ('Europe/Jersey','JE'), ('Europe/Kaliningrad','RU'), ('Europe/Kiev','UA'),
    ('Europe/Kirov','RU'), ('Europe/Kyiv','UA'), ('Europe/Lisbon','PT'), ('Europe/Ljubljana','SI'), ('Europe/London','GB'), ('Europe/Luxembourg','LU'),
    ('Europe/Madrid','ES'), ('Europe/Malta','MT'), ('Europe/Mariehamn','AX'), ('Europe/Minsk','BY'), ('Europe/Monaco','MC'), ('Europe/Moscow','RU'),
    ('Europe/Oslo','NO'), ('Europe/Paris','FR'), ('Europe/Podgorica','ME'), ('Europe/Prague','CZ'), ('Europe/Riga','LV'), ('Europe/Rome','IT'),
    ('Europe/Samara','RU'), ('Europe/San_Marino','SM'), ('Europe/Sarajevo','BA'), ('Europe/Saratov','RU'), ('Europe/Simferopol','UA'), ('Europe/Skopje','MK'),
    ('Europe/Sofia','BG'), ('Europe/Stockholm','SE'), ('Europe/Tallinn','EE'), ('Europe/Tirane','AL'), ('Europe/Ulyanovsk','RU'), ('Europe/Vaduz','LI'),
    ('Europe/Vatican','VA'), ('Europe/Vienna','AT'), ('Europe/Vilnius','LT'), ('Europe/Volgograd','RU'), ('Europe/Warsaw','PL'), ('Europe/Zagreb','HR'),
    ('Europe/Zurich','CH'), ('Indian/Antananarivo','MG'), ('Indian/Chagos','IO'), ('Indian/Christmas','CX'), ('Indian/Cocos','CC'), ('Indian/Comoro','KM'),
    ('Indian/Kerguelen','TF'), ('Indian/Mahe','SC'), ('Indian/Maldives','MV'), ('Indian/Mauritius','MU'), ('Indian/Mayotte','YT'), ('Indian/Reunion','RE'),
    ('Pacific/Apia','WS'), ('Pacific/Auckland','NZ'), ('Pacific/Bougainville','PG'), ('Pacific/Chatham','NZ'), ('Pacific/Chuuk','FM'), ('Pacific/Easter','CL'),
    ('Pacific/Efate','VU'), ('Pacific/Enderbury','KI'), ('Pacific/Fakaofo','TK'), ('Pacific/Fiji','FJ'), ('Pacific/Funafuti','TV'), ('Pacific/Galapagos','EC'),
    ('Pacific/Gambier','PF'), ('Pacific/Guadalcanal','SB'), ('Pacific/Guam','GU'), ('Pacific/Honolulu','US'), ('Pacific/Kanton','KI'), ('Pacific/Kiritimati','KI'),
    ('Pacific/Kosrae','FM'), ('Pacific/Kwajalein','MH'), ('Pacific/Majuro','MH'), ('Pacific/Marquesas','PF'), ('Pacific/Midway','UM'), ('Pacific/Nauru','NR'),
    ('Pacific/Niue','NU'), ('Pacific/Norfolk','NF'), ('Pacific/Noumea','NC'), ('Pacific/Pago_Pago','AS'), ('Pacific/Palau','PW'), ('Pacific/Pitcairn','PN'),
    ('Pacific/Pohnpei','FM'), ('Pacific/Ponape','FM'), ('Pacific/Port_Moresby','PG'), ('Pacific/Rarotonga','CK'), ('Pacific/Saipan','MP'), ('Pacific/Tahiti','PF'),
    ('Pacific/Tarawa','KI'), ('Pacific/Tongatapu','TO'), ('Pacific/Truk','FM'), ('Pacific/Wake','UM'), ('Pacific/Wallis','WF')
  ) v(z, c) where v.z = p_zone
$$;
revoke all on function private.zone_country(text) from public, anon, authenticated;

-- 처리방침에 'IPLocate로 접속 IP 확인'을 시행 7일 전에 알린다는 약속대로(개정 예고 2026-12-29), 시행 시각 전에는 묻지 않음 (대기는 쌓임)
create function private.vpn_check_starts_at() returns timestamptz language sql volatile set search_path = '' as $$
  select timestamptz '2027-01-05 00:00:00+09'
$$;
revoke all on function private.vpn_check_starts_at() from public, anon, authenticated;

-- 확인 대기인 사람만 IPLocate에 한 번 묻고 결과(예/아니오)를 남김. 키가 없으면(Vault 없음 포함 → 부르는 쪽이 오류를 삼킴)·한도면 그대로 대기
create function private.check_reported_ip(p_uid uuid, p_ip inet, p_time_zone text) returns void
language plpgsql volatile set search_path = '' as $$
declare
  c_url constant text := 'https://iplocate.io/api/lookup/';
  v_key text;
  v_status int;
  v_body text;
  v_res jsonb;
  v_tz_mismatch boolean;
  v_suspicious boolean;
begin
  if now() < private.vpn_check_starts_at() then
    return;
  end if;
  if not exists (select 1 from private.vpn_check_queue q where q.user_id = p_uid and (q.checked_at is null or q.reported_at > q.checked_at)) then
    return;
  end if;
  select s.decrypted_secret into v_key from vault.decrypted_secrets s where s.name = 'iplocate_api_key';
  if coalesce(v_key, '') = '' then
    return;
  end if;
  -- 하루 900번까지. 실패·시간 초과도 셈 (아래 블록이 실패해도 이 횟수는 남음)
  insert into private.vpn_check_usage as u (day, count) values ((now() at time zone 'utc')::date, 1)
  on conflict (day) do update set count = u.count + 1 where u.count < 900;
  if not found then
    return;
  end if;

  begin
    perform set_config('http.timeout_msec', '2000', true);
    select r.status, r.content into v_status, v_body from extensions.http_get(c_url || host(p_ip) || '?apikey=' || v_key) r;
    v_res := case when v_status = 200 then v_body::jsonb end;
    if jsonb_typeof(v_res -> 'privacy') is distinct from 'object' then
      return; -- 오류 응답(한도 초과 429 등)·깨진 응답: 다음에 다시
    end if;
    v_tz_mismatch := private.zone_country(p_time_zone) <> (v_res ->> 'country_code');
    v_suspicious := coalesce((v_res #>> '{privacy,is_vpn}')::boolean or (v_res #>> '{privacy,is_proxy}')::boolean
      or (v_res #>> '{privacy,is_hosting}')::boolean or (v_res #>> '{privacy,is_tor}')::boolean
      or (v_res #>> '{privacy,is_anonymous}')::boolean or v_tz_mismatch, false);
    update private.vpn_check_queue set
      checked_at = now(),
      suspicious = v_suspicious,
      is_vpn = (v_res #>> '{privacy,is_vpn}')::boolean,
      is_proxy = (v_res #>> '{privacy,is_proxy}')::boolean,
      is_hosting = (v_res #>> '{privacy,is_hosting}')::boolean,
      tz_mismatch = v_tz_mismatch
    where user_id = p_uid;
    update public.profiles set country_uncertain = v_suspicious where id = p_uid and country_uncertain is distinct from v_suspicious;
  exception when others then
    return; -- 확장 없음·시간 초과·깨진 값: 아무것도 안 남기고 다음에 다시
  end;
end $$;
revoke all on function private.check_reported_ip(uuid, inet, text) from public, anon, authenticated;

-- 시간대 인자가 생겨 새로 만듦 (같은 이름 두 개면 PostgREST가 인자 없는 호출을 못 고름). 인자 없는 호출(예전 웹·앱)은 기본값 null로 그대로
drop function public.refresh_my_country();
-- 20261224100000 본문 + p_time_zone + 1시간 제한을 지난 조회 때 신고된 계정 확인
create function public.refresh_my_country(p_time_zone text default null) returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_current text;
  v_ip inet;
  v_new text;
begin
  if v_uid is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  select p.country_code into v_current from public.profiles p where p.id = v_uid;

  begin
    v_ip := (current_setting('request.headers', true)::json ->> 'cf-connecting-ip')::inet;
  exception when invalid_text_representation then
    return v_current;
  end;
  if v_ip is null then
    return v_current;
  end if;

  -- 외부 조회는 사람마다 1시간에 한 번 (조회가 실패해도 시각은 남김: 무료 한도를 연타로 쓰지 않게)
  insert into private.country_lookups as l (user_id, looked_up_at) values (v_uid, now())
  on conflict (user_id) do update set looked_up_at = excluded.looked_up_at
    where l.looked_up_at <= now() - interval '1 hour';
  if not found then
    return v_current;
  end if;

  -- 신고된 계정 확인 (VPN 확인이 실패해도 나라 갱신은 그대로)
  begin
    perform private.check_reported_ip(v_uid, v_ip, p_time_zone);
  exception when others then
    null;
  end;

  v_new := private.lookup_country(v_ip);
  if v_new is null then
    return v_current;
  end if;
  -- 가입 국가는 비어 있을 때만 채움(SET 안의 country_code는 바꾸기 전 값), 횟수는 이전 나라가 있고 다를 때만 (첫 판정은 0)
  update public.profiles set
    country_code = v_new,
    country_since = case when country_code is distinct from v_new then now() else country_since end,
    signup_country = coalesce(signup_country, country_code, v_new),
    country_changes = case when country_code <> v_new then country_changes + 1 else country_changes end
  where id = v_uid and (country_code is distinct from v_new or signup_country is null);
  return v_new;
end $$;
revoke all on function public.refresh_my_country(text) from public, anon;
grant execute on function public.refresh_my_country(text) to authenticated;
