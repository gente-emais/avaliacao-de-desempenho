-- =====================================================================
-- Backup pelo RH administrador (16/12/2026)
-- Botão "Baixar backup" na Configuração: gera uma planilha com a base de colaboradores,
-- rodadas, avaliações, respostas, resultados, PDI e One a One (sem as notas privadas).
-- Cada download fica registrado em backups_registro, para o lembrete "Último backup".
-- =====================================================================

create table if not exists public.backups_registro (
  id bigint generated always as identity primary key,
  gerado_em timestamptz not null default now(),
  gerado_por uuid references public.pessoas(id),
  totais jsonb not null default '{}'::jsonb
);
comment on table public.backups_registro is 'Quem baixou o backup e quando (botão da Configuração do RH).';
create index if not exists backups_registro_gerado_em_idx on public.backups_registro (gerado_em desc);
create index if not exists backups_registro_gerado_por_idx on public.backups_registro (gerado_por);
alter table public.backups_registro enable row level security;
revoke all on public.backups_registro from anon, authenticated;

-- Último backup, para o lembrete na tela (só RH).
create or replace function public.ultimo_backup()
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  select case when public.eh_rh() then (
    select jsonb_build_object('gerado_em', b.gerado_em, 'nome', p.nome, 'totais', b.totais)
      from public.backups_registro b left join public.pessoas p on p.id = b.gerado_por
     order by b.gerado_em desc limit 1)
  end
$function$;

-- Conteúdo do backup. Só o RH administrador. Já sai com nomes legíveis para a planilha.
create or replace function public.exportar_backup()
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v jsonb;
  v_eu uuid := public.eu();
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador baixa o backup'; end if;

  with
  pes as (select id, cpf, nome from public.pessoas),
  colaboradores as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'CPF', p.cpf, 'Nome', p.nome, 'E-mail', p.email, 'Cargo', p.cargo,
      'Data de admissão', to_char(p.data_admissao, 'DD/MM/YYYY'), 'Área', p.area, 'Perfil de avaliação', pf.nome,
      'CPF do gestor', g.cpf, 'Nome do gestor', g.nome,
      'CPF do gestor secundário', g2.cpf, 'Nome do gestor secundário', g2.nome,
      'CPF do BP', bp.cpf, 'Acesso assistido (S/N)', case when p.acesso_assistido then 'S' else 'N' end,
      'Papel no sistema', case p.papel::text when 'admin_rh' then 'RH administrador' when 'bp_rh' then 'BP do RH' else 'Participante' end,
      'Situação', case when p.ativo then 'Ativo' else 'Inativo' end,
      'Tem login', case when p.user_id is not null then 'Sim' else 'Não' end
    ) order by p.nome), '[]'::jsonb) j
      from public.pessoas p
      left join public.perfis pf on pf.id = p.perfil_id
      left join pes g on g.id = p.gestor_id
      left join pes g2 on g2.id = p.gestor_secundario_id
      left join pes bp on bp.id = p.bp_id
  ),
  rodadas as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'Rodada', r.nome, 'Tipo', case r.tipo::text when 'contratacao' then 'Contratação de Desempenho' when 'avaliativo' then 'Ciclo Avaliativo' else 'Ciclo de Feedback' end,
      'Ano', r.ano, 'Situação', r.status::text, 'Somente leitura', case when r.somente_leitura then 'Sim' else 'Não' end,
      'Etapas', (select string_agg(e.nome || ' (' || to_char(e.inicio, 'DD/MM/YYYY') || ' a ' || to_char(e.fim, 'DD/MM/YYYY') || ', ' || e.status::text || ')', '; ' order by e.ordem)
                   from public.rodada_etapas e where e.rodada_id = r.id),
      'Prazo do feedback', to_char(r.prazo_feedback, 'DD/MM/YYYY'),
      'Resultado liberado em', to_char(r.resultado_liberado_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'),
      'Participantes', (select count(*) from public.rodada_participantes x where x.rodada_id = r.id),
      'Criada em', to_char(r.criado_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')
    ) order by r.ano desc, r.nome), '[]'::jsonb) j
      from public.rodadas r
  ),
  avaliacoes as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'Rodada', r.nome, 'Ano', r.ano,
      'Grupo', case a.grupo::text when 'auto' then 'Autoavaliação' when 'gestor' then 'Gestor avalia' when 'lider' then 'Avalia o líder' else 'Par' end,
      'CPF do avaliado', av.cpf, 'Avaliado', av.nome, 'Avaliador', ad.nome, 'Formulário', f.nome,
      'Situação', a.status::text, 'Preenchido por', pp.nome,
      'Iniciada em', to_char(a.iniciada_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'),
      'Enviada em', to_char(a.enviada_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'),
      'Concluída em', to_char(a.concluida_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'),
      'Nota original (revisão)', rv.nota_original, 'Nota ajustada (revisão)', rv.nota_ajustada,
      'Comentário da revisão', rv.comentario, 'Revisor', rvp.nome,
      'Aceite em', to_char(ac.aceito_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')
    ) order by r.ano desc, r.nome, av.nome, a.grupo), '[]'::jsonb) j
      from public.avaliacoes a
      join public.rodadas r on r.id = a.rodada_id
      left join pes av on av.id = a.avaliado_id
      left join pes ad on ad.id = a.avaliador_id
      left join pes pp on pp.id = a.preenchido_por
      left join public.formularios f on f.id = a.formulario_id
      left join lateral (select * from public.revisoes x where x.avaliacao_id = a.id order by x.criado_em desc limit 1) rv on true
      left join pes rvp on rvp.id = rv.revisor_id
      left join public.aceites ac on ac.avaliacao_id = a.id
  ),
  respostas as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'Rodada', r.nome, 'Ano', r.ano,
      'Grupo', case a.grupo::text when 'auto' then 'Autoavaliação' when 'gestor' then 'Gestor avalia' when 'lider' then 'Avalia o líder' else 'Par' end,
      'CPF do avaliado', av.cpf, 'Avaliado', av.nome, 'Avaliador', ad.nome,
      'Bloco', b.nome, 'Competência', c.nome, 'Ordem', q.ordem, 'Pergunta', q.texto,
      'Nota', rs.valor, 'Nota (texto)', eo.rotulo, 'Opção', rs.opcao, 'Resposta', rs.texto, 'Evidência', rs.evidencia,
      'Atualizada em', to_char(rs.atualizado_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')
    ) order by r.ano desc, r.nome, av.nome, a.grupo, b.id, q.ordem), '[]'::jsonb) j
      from public.respostas rs
      join public.avaliacoes a on a.id = rs.avaliacao_id
      join public.rodadas r on r.id = a.rodada_id
      join public.perguntas q on q.id = rs.pergunta_id
      left join public.blocos b on b.id = q.bloco_id
      left join public.competencias c on c.id = b.competencia_id
      left join public.escala_opcoes eo on eo.escala_id = q.escala_id and eo.valor = rs.valor
      left join pes av on av.id = a.avaliado_id
      left join pes ad on ad.id = a.avaliador_id
  ),
  resultados as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'Rodada', r.nome, 'Ano', r.ano, 'CPF', p.cpf, 'Colaborador', p.nome,
      'Nota calculada', x.nota_calculada, 'Nota final', x.nota_final, 'Faixa', x.faixa_nome,
      'Nota da autoavaliação', x.nota_autoavaliacao,
      'Calculado em', to_char(x.calculado_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')
    ) order by r.ano desc, r.nome, p.nome), '[]'::jsonb) j
      from public.resultados x
      join public.rodadas r on r.id = x.rodada_id
      left join pes p on p.id = x.pessoa_id
  ),
  pdi as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'CPF', p.cpf, 'Colaborador', p.nome, 'Ano', o.ano,
      'Tipo', case o.tipo::text when 'carreira' then 'Carreira' else 'Desenvolvimento' end,
      'Objetivo', o.nome, 'Descrição', o.descricao, 'Competência', c.nome,
      'Início', to_char(o.inicio, 'DD/MM/YYYY'), 'Fim', to_char(o.fim, 'DD/MM/YYYY'), 'Carga horária', o.carga_horaria,
      'Situação', o.status::text,
      'Tarefas', (select string_agg(case when t.concluida then '[feita] ' else '[aberta] ' end || t.nome, '; ' order by t.ordem)
                    from public.pdi_tarefas t where t.objetivo_id = o.id),
      'Criado por', cp.nome, 'Criado em', to_char(o.criado_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')
    ) order by p.nome, o.ano desc), '[]'::jsonb) j
      from public.pdi_objetivos o
      left join pes p on p.id = o.pessoa_id
      left join pes cp on cp.id = o.criado_por
      left join public.competencias c on c.id = o.competencia_id
  ),
  one_a_one as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'Data', to_char(e.data, 'DD/MM/YYYY'), 'Gestor', g.nome, 'Liderado', l.nome,
      'Pauta', e.pauta, 'Anotações compartilhadas', e.anotacoes_compartilhadas,
      'Próximo encontro', to_char(e.proximo_encontro, 'DD/MM/YYYY'),
      'Combinado', cb.acao, 'Responsável', rp.nome, 'Prazo', to_char(cb.prazo, 'DD/MM/YYYY'),
      'Situação do combinado', cb.status::text, 'Atualização', cb.atualizacao
    ) order by e.data desc, g.nome, l.nome), '[]'::jsonb) j
      from public.encontros e
      left join pes g on g.id = e.gestor_id
      left join pes l on l.id = e.liderado_id
      left join public.encontro_combinados cb on cb.encontro_id = e.id
      left join pes rp on rp.id = cb.responsavel_id
  )
  select jsonb_build_object(
    'gerado_em', to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'),
    'gerado_por', (select nome from public.pessoas where id = v_eu),
    'colaboradores', (select j from colaboradores),
    'rodadas', (select j from rodadas),
    'avaliacoes', (select j from avaliacoes),
    'respostas', (select j from respostas),
    'resultados', (select j from resultados),
    'pdi', (select j from pdi),
    'one_a_one', (select j from one_a_one)
  ) into v;

  insert into public.backups_registro (gerado_por, totais)
  values (v_eu, jsonb_build_object(
    'colaboradores', jsonb_array_length(v->'colaboradores'), 'rodadas', jsonb_array_length(v->'rodadas'),
    'avaliacoes', jsonb_array_length(v->'avaliacoes'), 'respostas', jsonb_array_length(v->'respostas'),
    'resultados', jsonb_array_length(v->'resultados'), 'pdi', jsonb_array_length(v->'pdi'),
    'one_a_one', jsonb_array_length(v->'one_a_one')));

  return v;
end $function$;

revoke execute on function public.ultimo_backup() from public, anon;
revoke execute on function public.exportar_backup() from public, anon;
grant execute on function public.ultimo_backup() to authenticated;
grant execute on function public.exportar_backup() to authenticated;
