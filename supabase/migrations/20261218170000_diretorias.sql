-- Diretorias (validado com o Filipe em 18/12/2026)
-- Cada diretoria tem um líder. A pessoa entra na diretoria do primeiro líder acima dela no
-- organograma (ou dela mesma, se for o líder). O Financeiro responde direto ao presidente,
-- por isso o gerente financeiro é líder de diretoria. O presidente não tem diretoria.
create table if not exists public.diretorias (
  lider_id uuid primary key references public.pessoas(id) on delete cascade,
  nome text not null check (char_length(nome) between 1 and 80),
  criado_em timestamptz not null default now()
);
alter table public.diretorias enable row level security;
drop policy if exists ver on public.diretorias;
create policy ver on public.diretorias for select to authenticated using (true);
drop policy if exists altera on public.diretorias;
create policy altera on public.diretorias for all to authenticated using (public.eh_admin()) with check (public.eh_admin());
grant select, insert, update, delete on public.diretorias to authenticated;

insert into public.diretorias (lider_id, nome)
select p.id, v.nome
  from (values
    ('JESSICA ARIANE MORAIS SANTOS', 'Engenharia'),
    ('CALIXTO CEZARIO ABELAMA NETO', 'Comercial'),
    ('FILIPE AUGUSTO FERREIRA', 'Operações'),
    ('LEANDRO GARCIA', 'Relacionamento'),
    ('TATIANE CRISTINA SILVERIO ABELAMA', 'Dono do Produto'),
    ('LUIZ FABIANO DE SANTI', 'TI & Inovação'),
    ('DJALMA OLIVEIRA NUNES', 'Incorporação'),
    ('VITOR RAFAEL BARROS DE CASTRO', 'Financeiro')) v(pessoa, nome)
  join public.pessoas p on p.nome = v.pessoa and p.ativo
on conflict (lider_id) do update set nome = excluded.nome;
