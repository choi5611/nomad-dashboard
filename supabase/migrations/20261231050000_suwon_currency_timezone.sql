-- 수원만 통화 USD·시간대 UTC로 잘못 등록돼 환율이 "1 USD = 1.00 USD", 시계가 9시간 늦게 나옴
update public.cities set currency_code = 'KRW', timezone = 'Asia/Seoul'
where name = 'suwon-(팔달구,-gyeonggi)' and country_code = 'KR' and currency_code = 'USD' and timezone = 'UTC';
