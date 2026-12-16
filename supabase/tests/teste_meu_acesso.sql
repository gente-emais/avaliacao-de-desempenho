reset role;
select pg_temp.como('00000000-0000-0000-0000-000000000005');
select 'A1 ' || coalesce((public.meu_acesso() -> 'pessoa' ->> 'nome') || ' equipe=' || (public.meu_acesso() ->> 'tem_equipe') || ' auto=' || (public.meu_acesso() ->> 'tem_autoavaliacao'), 'NULO');
reset role;
select pg_temp.como('00000000-0000-0000-0000-000000000004');
select 'A2 ' || coalesce((public.meu_acesso() -> 'pessoa' ->> 'nome') || ' equipe=' || (public.meu_acesso() ->> 'tem_equipe'), 'NULO');
reset role;
