-- Solo para una base local vacía y desechable. No ejecutar en Supabase.
\set ON_ERROR_STOP on
create role anon nologin;
create role authenticated nologin;
create table public.spinout_members (
 id uuid primary key default gen_random_uuid(), full_name text, member_number text unique,
 category text, issued_on date default '2020-01-01', status text default 'ACTIVA',
 city text default 'Lima', photo text, email text default 'solo-local@example.invalid',
 phone text, donation numeric, receipt text,
 constraint spinout_members_category_check check(category = 'COM'),
 constraint spinout_members_member_number_check check(member_number ~ '^SO-[0-9]{4}-[0-9]{3}-COM$')
);
alter table public.spinout_members enable row level security;
grant select, insert, update, delete on public.spinout_members to anon;
create function public.get_spinout_member(p_id uuid) returns jsonb language sql as $$select null::jsonb$$;
\ir lookup.sql
begin;
insert into public.spinout_members(full_name, member_number, category,expires_on)
 values ('Ángela Núñez', 'SO-2026-009-COM', 'COM', null),
        ('Luz Díaz', 'SO-2026-021-DIG', 'DIG', '2020-01-02'),
        ('Luz Diaz', 'SO-2026-022-AI', 'AI', null),
        ('Sara Álvarez', 'SO-2026-023-AIP', 'AIP', null);
insert into public.spinout_members(full_name, member_number, category)
 select 'Luz Díaz','SO-2026-30'||n||'-COM','COM' from generate_series(1,6) as n;
insert into public.spinout_members(full_name, member_number, category)
 select 'Nombre '||chr(64+n),'SO-2026-10'||n||'-COM','COM' from generate_series(1,8) as n;
do $$
begin
  begin
    insert into public.spinout_members(full_name, member_number, category)
    values ('Prueba local','SO-2026-555-DIG','AI');
    raise exception 'Se admitió un código con otra categoría';
  exception when check_violation then null;
  end;
  begin
    insert into public.spinout_members(full_name, member_number, category, expires_on)
    values ('Prueba local','SO-2026-556-COM','COM','2019-01-01');
    raise exception 'Se admitió un vencimiento anterior a la emisión';
  exception when check_violation then null;
  end;
end $$;
set local role anon;
set local request.headers = '{"cf-connecting-ip":"127.0.0.1"}';
do $$
declare
  a jsonb := public.search_spinout_members('so 2026 009 com');
  detail jsonb := public.get_spinout_member((a->>'id')::uuid);
begin
  assert not has_table_privilege(current_user,'public.spinout_members','select,insert,update,delete');
  assert a ? 'id' and a - 'id' = '{}';
  assert a = public.search_spinout_members('SO-2026-009-COM');
  assert a = public.search_spinout_members('SO2026009COM');
  assert a = public.search_spinout_members('ÁNGELA   NUNEZ',true);
  assert a = public.search_spinout_members('angela núñez',true);
  assert public.search_spinout_members('LUZ DIAZ',true) = '{"duplicate":true}';
  assert public.search_spinout_members('SO-2026-999-COM') = '{"suggestions":[]}';
  assert public.search_spinout_members('so-2026-00') = '{"suggestions":[]}';
  assert public.search_spinout_members('%%_') = '{"suggestions":[]}';
  assert public.search_spinout_members('an') = '{"suggestions":[]}';
  assert public.search_spinout_members('NÚÑ') = '{"suggestions":[{"full_name":"Ángela Núñez","category":"COM"}]}';
  assert jsonb_array_length(public.search_spinout_members('nom')->'suggestions')=5;
  assert detail->>'full_name' = 'Ángela Núñez';
  assert detail - array['id','full_name','member_number','category','status','issued_on','expires_on','city','photo'] = '{}';
  assert public.get_spinout_member(gen_random_uuid()) is null;
  assert public.get_spinout_member((public.search_spinout_members('SO2026021DIG')->>'id')::uuid)->>'status' = 'VENCIDA';
  assert public.search_spinout_members('SO2026022AI') ? 'id';
  assert public.search_spinout_members('SO2026023AIP') ? 'id';
end $$;
set local request.headers = '{"cf-connecting-ip":"127.0.0.2"}';
do $$
begin
  for n in 1..30 loop perform public.search_spinout_members('nom'); end loop;
  begin
    perform public.search_spinout_members('nom');
    raise exception 'No se alcanzó el límite';
  exception when sqlstate 'PT429' then null;
  end;
end $$;
rollback;