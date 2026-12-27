-- Solo para el proyecto spinout-members. Las reglas de RLS siguen intactas.
begin;
set local lock_timeout = '5s';

-- Sustituir los dos CHECK de Comunidad en la misma transacción. Mantener
-- el sufijo ligado a la categoría y el número permanente de cada registro.
alter table public.spinout_members
  add column if not exists expires_on date,
  drop constraint if exists spinout_members_category_check,
  drop constraint if exists spinout_members_member_number_check,
  drop constraint if exists spinout_members_expiry_check,
  add constraint spinout_members_category_check
    check (category in ('COM', 'DIG', 'AI', 'AIP')),
  add constraint spinout_members_member_number_check
    check (member_number ~ '^SO-[0-9]{4}-[0-9]{3}-(COM|DIG|AI|AIP)$'
           and split_part(member_number, '-', 4) = category),
  add constraint spinout_members_expiry_check
    check (expires_on is null or expires_on >= issued_on);
revoke all on table public.spinout_members from public, anon;

-- Mantener la firma del RPC de los QR y limitar su resultado en el servidor.
-- No conceder acceso a la tabla ni devolver las demás columnas del registro.
do $migration$
declare
  result_type regtype := (
    select prorettype from pg_proc where oid = 'public.get_spinout_member(uuid)'::regprocedure
  );
begin
  if result_type not in ('json'::regtype, 'jsonb'::regtype) then
    raise exception 'Revisar el tipo de retorno de get_spinout_member antes de migrar';
  end if;
  execute format($definition$
    create or replace function public.get_spinout_member(p_id uuid)
    returns %s language sql stable security definer
    set search_path = pg_catalog
    as $body$
      select jsonb_build_object(
        'id', id, 'member_number', member_number, 'full_name', full_name,
        'category', category, 'issued_on', issued_on, 'expires_on', expires_on,
        'status', case when expires_on < (now() at time zone 'America/Lima')::date
                       then 'VENCIDA' else status::text end,
        'photo', photo, 'city', city
      )::%s
      from public.spinout_members where id = p_id
    $body$
  $definition$, result_type, result_type);
end
$migration$;
revoke all on function public.get_spinout_member(uuid) from public;
grant execute on function public.get_spinout_member(uuid) to anon, authenticated;

create schema if not exists spinout_private;
revoke all on schema spinout_private from public, anon, authenticated;

create table if not exists spinout_private.search_limits (
  minute_at timestamptz not null,
  client_hash bytea not null,
  hits integer not null,
  primary key (minute_at, client_hash)
);
revoke all on spinout_private.search_limits from public, anon, authenticated;

create or replace function spinout_private.name_key(value text)
returns text language sql immutable strict
set search_path = pg_catalog
as $$
  select lower(regexp_replace(
    normalize(btrim(regexp_replace(value, '[[:space:]]+', ' ', 'g')), NFD),
    U&'[\0300-\036f]', '', 'g'
  ))
$$;
revoke all on function spinout_private.name_key(text) from public, anon, authenticated;

create or replace function public.search_spinout_members(p_query text, p_open boolean default false)
returns jsonb language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  headers jsonb := nullif(current_setting('request.headers', true), '')::jsonb;
  client text := coalesce(nullif(headers->>'cf-connecting-ip', ''),
    nullif(split_part(headers->>'x-forwarded-for', ',', 1), ''), 'shared');
  bucket timestamptz := date_trunc('minute', statement_timestamp());
  q text;
  code text;
  matches uuid[];
  suggestions jsonb;
begin
  -- Una cuota compartida si el proxy no proporciona la IP. No guardar
  -- nombres, códigos ni direcciones en claro.
  delete from spinout_private.search_limits where minute_at < bucket - interval '1 minute';
  insert into spinout_private.search_limits as quota (minute_at, client_hash, hits)
    values (bucket, sha256(convert_to(extract(epoch from bucket)::text || ':' || client, 'UTF8')), 1)
    on conflict (minute_at, client_hash) do update set hits = quota.hits + 1
    where quota.hits < 30;
  if not found then
    raise sqlstate 'PT429' using message = 'Espera un minuto antes de volver a buscar.';
  end if;

  if p_query is null or char_length(p_query) > 160 then
    return '{"suggestions":[]}';
  end if;
  code := upper(regexp_replace(p_query, '[-[:space:]]', '', 'g'));
  if code ~ '^SO[0-9]{7}(COM|DIG|AI|AIP)$' then
    select array_agg(id) into matches from public.spinout_members
    where member_number = 'SO-' || substr(code, 3, 4) || '-' || substr(code, 7, 3) || '-' || substr(code, 10);
    if cardinality(matches) = 1 then
      return jsonb_build_object('id', matches[1]);
    end if;
    return '{"suggestions":[]}';
  end if;

  q := spinout_private.name_key(p_query);
  if char_length(regexp_replace(q, '[^[:alpha:]]', '', 'g')) < 3 or q ~ '[0-9]' then
    return '{"suggestions":[]}';
  end if;

  -- Resolver el nombre completo antes del límite, incluso si hay más de
  -- cinco personas con el mismo nombre. Ningún UUID sale en las sugerencias.
  if p_open then
    select array_agg(id) into matches from (
      select id from public.spinout_members
      where spinout_private.name_key(full_name) = q limit 2
    ) as exact;
    if cardinality(matches) > 1 then
      return '{"duplicate":true}';
    elsif cardinality(matches) = 1 then
      return jsonb_build_object('id', matches[1]);
    end if;
  end if;

  select jsonb_agg(jsonb_build_object('full_name', full_name, 'category', category)
                   order by position_in_name, name_key, category)
  into suggestions
  from (
    select min(full_name) as full_name, category,
           name_key, strpos(name_key, q) as position_in_name
    from (
      select full_name, category, spinout_private.name_key(full_name) as name_key
      from public.spinout_members
    ) as names
    where strpos(name_key, q) > 0
    group by name_key, category
    order by position_in_name, name_key, category
    limit 5
  ) as unique_names;
  return jsonb_build_object('suggestions', coalesce(suggestions, '[]'::jsonb));
end
$$;

revoke all on function public.search_spinout_members(text, boolean) from public, anon, authenticated;
grant execute on function public.search_spinout_members(text, boolean) to anon, authenticated;

notify pgrst, 'reload schema';
commit;