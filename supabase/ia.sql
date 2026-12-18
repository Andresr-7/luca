-- Luca · Uso diario de "Pregúntale a Luca" con IA. Ejecutar UNA vez (elige "Run without RLS").
create table if not exists public.ia_uso (
  user_id uuid not null references auth.users on delete cascade,
  dia date not null,
  n int not null default 0,
  primary key (user_id, dia)
);
alter table public.ia_uso enable row level security; -- sin políticas: solo la función (service_role) la toca
