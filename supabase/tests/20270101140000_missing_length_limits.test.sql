-- 20270101140000_missing_length_limits: 라운지 태그·소개·방 별명은 한도까지만 (앱을 거치지 않고 불러도)
begin;
select tests.create_user('alice');
select tests.login(tests.id('alice'));

-- 되어야 함: 한도 딱 맞게, 태그 없이도
create temp table r as select public.create_chat_room('방', null, array[repeat('가', 49), repeat('나', 50)], true) id;
select public.create_chat_room('태그 없음', null, null, false);
update chat_rooms set tags = array_fill('a'::text, array[50]) where id = (select id from r);
update profiles set bio = repeat('가', 300) where id = tests.id('alice');
update room_members set custom_name = repeat('가', 50) where room_id = (select id from r);
select tests.ok((select cardinality(tags) = 50 from chat_rooms where id = (select id from r))
  and (select char_length(custom_name) = 50 from public.my_room_custom_names() where room_id = (select id from r)), '한도까지는 저장됨');
update profiles set bio = null where id = tests.id('alice');
update room_members set custom_name = null where room_id = (select id from r);

-- 막혀야 함: 한 글자·한 개만 넘어도, 만들 때도 고칠 때도
select tests.expect_error($$select public.create_chat_room('방', null, array[repeat('x', 101)], true)$$, '23514');
select tests.expect_error($$select public.create_chat_room('방', null, array[repeat('x', 50), repeat('y', 50)], true)$$, '23514');
select tests.expect_error($$update chat_rooms set tags = array[repeat('x', 1000000)] where is_anonymous$$, '23514');
select tests.expect_error($$update chat_rooms set tags = array_fill(''::text, array[51]) where is_anonymous$$, '23514');
select tests.expect_error($$update chat_rooms set tags = array_fill(null::text, array[1000]) where is_anonymous$$, '23514');
select tests.expect_error($$update profiles set bio = repeat('x', 301) where id = auth.uid()$$, '23514');
select tests.expect_error($$update room_members set custom_name = repeat('x', 51) where user_id = auth.uid()$$, '23514');
select tests.logout();
rollback;
