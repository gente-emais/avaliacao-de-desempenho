-- Elegibilidade nas rodadas.
-- Ciclo Avaliativo e Ciclo de Feedback: só entra quem atuou pelo menos 6 meses no ano da rodada
-- (admissão até 30/06). Quem entrou de 01/07 em diante fica na foto da rodada como "não elegível":
-- continua visível para o gestor e o RH, mas não recebe formulários, não gera pendência, não é avaliado
-- pelo time e não avalia o gestor nem pares. Contratação de Desempenho e One a One valem para todos.
-- Sem data de admissão no cadastro: entra (o RH vê o aviso ao abrir a rodada).

alter table public.rodada_participantes add column if not exists motivo_inelegivel text;
comment on column public.rodada_participantes.aprovado is 'false = fora da rodada (não elegível): não recebe formulários.';
comment on column public.rodada_participantes.motivo_inelegivel is 'Por que a pessoa está fora da rodada (ex.: admissão depois de 30/06 do ano).';

create or replace function public._motivo_inelegivel(p_tipo public.tipo_rodada, p_ano int, p_admissao date)
returns text language sql immutable set search_path = '' as $$
  select case when p_tipo <> 'contratacao' and p_admissao is not null and p_admissao > make_date(p_ano, 6, 30)
              then 'Admissão em ' || to_char(p_admissao, 'DD/MM/YYYY') || ': menos de 6 meses de atuação em ' || p_ano
         end
$$;

-- Prévia para o RH antes de abrir: quantos ficam fora de cada ciclo do ano
create or replace function public.previa_elegibilidade(p_ano int)
returns table (pessoa_id uuid, nome text, area text, data_admissao date, motivo text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.nome, p.area, p.data_admissao, public._motivo_inelegivel('avaliativo', p_ano, p.data_admissao)
    from public.pessoas p
   where p.ativo and p.perfil_id is not null and public.eh_admin()
     and (p.data_admissao is null or public._motivo_inelegivel('avaliativo', p_ano, p.data_admissao) is not null)
   order by p.nome
$$;

-- Abrir rodada: gestor (ou gestor secundário) inativo não entra como avaliador; quem não é elegível
-- entra na foto com aprovado = false e motivo.
create or replace function public.abrir_rodada(p_rodada uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.rodadas;
  qtd_part int; qtd_av int;
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador abre rodadas'; end if;
  select * into r from public.rodadas where id = p_rodada for update;
  if r.status <> 'rascunho' then raise exception 'A rodada já foi aberta'; end if;
  if not exists (select 1 from public.rodada_etapas where rodada_id = p_rodada) then
    raise exception 'Informe as datas das etapas antes de abrir';
  end if;

  -- Faixas: copia o modelo padrão se a rodada não tiver as próprias.
  if r.tipo = 'avaliativo' and not exists (select 1 from public.faixas_classificacao where rodada_id = p_rodada) then
    insert into public.faixas_classificacao (rodada_id, nome, minimo, maximo, ordem)
    select p_rodada, nome, minimo, maximo, ordem from public.faixas_classificacao where rodada_id is null;
  end if;

  -- 1. Foto das pessoas
  insert into public.rodada_participantes
    (rodada_id, pessoa_id, nome, cargo, area, perfil_id, gestor_id, gestor_secundario_id, bp_id, acesso_assistido,
     aprovado, motivo_inelegivel)
  select p_rodada, p.id, p.nome, p.cargo, p.area, p.perfil_id,
         (select g.id from public.pessoas g where g.id = p.gestor_id and g.ativo),          -- gestor inativo não avalia
         (select g.id from public.pessoas g where g.id = p.gestor_secundario_id and g.ativo), p.bp_id,
         p.acesso_assistido or coalesce(pf.acesso_assistido, false),
         public._motivo_inelegivel(r.tipo, r.ano, p.data_admissao) is null,
         public._motivo_inelegivel(r.tipo, r.ano, p.data_admissao)
    from public.pessoas p
    left join public.perfis pf on pf.id = p.perfil_id
   where p.ativo and p.perfil_id is not null
  on conflict (rodada_id, pessoa_id) do nothing;
  get diagnostics qtd_part = row_count;

  -- 2. Formulário de cada participante (função participantes_da_rodada)
  if exists (select 1 from public.participantes_da_rodada(p_rodada) where formulario_id is null) then
    raise exception 'Há perfis sem formulário nesta rodada: %',
      (select string_agg(distinct coalesce(pf.nome, 'sem perfil'), ', ')
         from public.participantes_da_rodada(p_rodada) x left join public.perfis pf on pf.id = x.perfil_id where x.formulario_id is null);
  end if;

  -- 3. Gestor avalia / registra (todas as rodadas)
  insert into public.avaliacoes (rodada_id, formulario_id, grupo, avaliado_id, avaliador_id)
  select p_rodada, x.formulario_id, 'gestor', x.pessoa_id, x.gestor_id
    from public.participantes_da_rodada(p_rodada) x
   where x.gestor_id is not null
     and exists (select 1 from public.formulario_blocos fb where fb.formulario_id = x.formulario_id and fb.grupo = 'gestor')
  on conflict do nothing;

  -- 4. Autoavaliação / resposta do colaborador (só quem tem login)
  insert into public.avaliacoes (rodada_id, formulario_id, grupo, avaliado_id, avaliador_id)
  select p_rodada, x.formulario_id, 'auto', x.pessoa_id, x.pessoa_id
    from public.participantes_da_rodada(p_rodada) x
   where not x.acesso_assistido
     and exists (select 1 from public.formulario_blocos fb where fb.formulario_id = x.formulario_id and fb.grupo = 'auto')
  on conflict do nothing;

  -- 5. Colaborador avalia o gestor (gestor fora da rodada por elegibilidade não é avaliado)
  insert into public.avaliacoes (rodada_id, formulario_id, grupo, avaliado_id, avaliador_id)
  select p_rodada, x.formulario_id, 'lider', x.gestor_id, x.pessoa_id
    from public.participantes_da_rodada(p_rodada) x
   where not x.acesso_assistido and x.gestor_id is not null
     and not exists (select 1 from public.rodada_participantes g where g.rodada_id = p_rodada and g.pessoa_id = x.gestor_id and not g.aprovado)
     and exists (select 1 from public.formulario_blocos fb where fb.formulario_id = x.formulario_id and fb.grupo = 'lider')
  on conflict do nothing;

  -- 6. Pares: todos do mesmo perfil se avaliam (ex.: Diretoria)
  insert into public.indicacoes (rodada_id, avaliado_id, avaliador_id, grupo, indicado_por)
  select p_rodada, x.pessoa_id, y.pessoa_id, 'par', public.eu()
    from public.participantes_da_rodada(p_rodada) x
    join public.participantes_da_rodada(p_rodada) y on y.perfil_id = x.perfil_id and y.pessoa_id <> x.pessoa_id and not y.acesso_assistido
   where exists (select 1 from public.formulario_blocos fb where fb.formulario_id = x.formulario_id and fb.grupo = 'par')
  on conflict do nothing;

  insert into public.avaliacoes (rodada_id, formulario_id, grupo, avaliado_id, avaliador_id)
  select p_rodada, x.formulario_id, 'par', i.avaliado_id, i.avaliador_id
    from public.indicacoes i
    join public.participantes_da_rodada(p_rodada) x on x.pessoa_id = i.avaliado_id
   where i.rodada_id = p_rodada and i.grupo = 'par' and i.aprovada
  on conflict do nothing;

  select count(*) into qtd_av from public.avaliacoes where rodada_id = p_rodada;

  update public.rodadas set status = 'aberta', foto_em = now() where id = p_rodada;
  update public.rodada_etapas set status = 'aberta'
   where rodada_id = p_rodada and ordem = (select min(ordem) from public.rodada_etapas where rodada_id = p_rodada);

  return jsonb_build_object('ok', true, 'participantes', qtd_part, 'avaliacoes', qtd_av,
    'nao_elegiveis', (select count(*) from public.rodada_participantes where rodada_id = p_rodada and not aprovado));
end $$;

-- Mudança no cadastro durante a rodada (inclusive a data de admissão): refaz a foto e reavalia a elegibilidade.
create or replace function public.atualizar_participante(p_pessoa uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  rp record;
  v_motivo text;
  v_form integer;
  v_canceladas int := 0; v_criadas int := 0; n int; v_rodadas int := 0;
  p public.pessoas;
  v_assist boolean;
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador atualiza participantes'; end if;
  select * into p from public.pessoas where id = p_pessoa;
  if p.id is null then raise exception 'Pessoa não encontrada'; end if;
  v_assist := p.acesso_assistido or coalesce((select acesso_assistido from public.perfis where id = p.perfil_id), false);

  for rp in
    select x.id, x.rodada_id, r.tipo, r.ano
      from public.rodada_participantes x
      join public.rodadas r on r.id = x.rodada_id
     where x.pessoa_id = p_pessoa and r.status = 'aberta' and not r.somente_leitura
  loop
    v_rodadas := v_rodadas + 1;
    v_motivo := public._motivo_inelegivel(rp.tipo, rp.ano, p.data_admissao);

    -- 1. Nova foto da pessoa nesta rodada
    update public.rodada_participantes
       set nome = p.nome, cargo = p.cargo, area = p.area, perfil_id = p.perfil_id, gestor_id = p.gestor_id,
           gestor_secundario_id = p.gestor_secundario_id, bp_id = p.bp_id, acesso_assistido = v_assist,
           aprovado = v_motivo is null, motivo_inelegivel = v_motivo
     where id = rp.id;

    -- 1b. Fora da rodada por elegibilidade: cancela o que estiver aberto sobre ela, dela e do time sobre ela
    if v_motivo is not null then
      update public.avaliacoes a set status = 'cancelada'
       where a.rodada_id = rp.rodada_id and a.status in ('pendente', 'em_andamento')
         and (a.avaliado_id = p_pessoa or (a.avaliador_id = p_pessoa and a.grupo in ('lider', 'par')));
      get diagnostics n = row_count; v_canceladas := v_canceladas + n;
      continue;
    end if;

    v_form := coalesce(
      (select formulario_id from public.rodada_formularios where rodada_id = rp.rodada_id and perfil_id = p.perfil_id),
      (select formulario_id from public.rodada_formularios where rodada_id = rp.rodada_id and perfil_id is null));

    -- 2. Cancela o que não vale mais (só pendentes e em andamento)
    update public.avaliacoes a
       set status = 'cancelada'
     where a.rodada_id = rp.rodada_id
       and a.status in ('pendente', 'em_andamento')
       and (
            (a.avaliado_id = p_pessoa and a.grupo = 'gestor'
               and (a.formulario_id is distinct from v_form or a.avaliador_id is distinct from p.gestor_id))
         or (a.avaliado_id = p_pessoa and a.grupo = 'auto'
               and (a.formulario_id is distinct from v_form or v_assist
                    or not exists (select 1 from public.formulario_blocos fb where fb.formulario_id = v_form and fb.grupo = 'auto')))
         or (a.avaliador_id = p_pessoa and a.grupo = 'lider'
               and (a.formulario_id is distinct from v_form or a.avaliado_id is distinct from p.gestor_id or v_assist
                    or not exists (select 1 from public.formulario_blocos fb where fb.formulario_id = v_form and fb.grupo = 'lider')))
       );
    get diagnostics n = row_count; v_canceladas := v_canceladas + n;

    if v_form is null then continue; end if;

    -- 3. Cria (ou reativa) o que passou a valer
    -- (se o gestor anterior já concluiu, mantém a avaliação dele e não cria outra)
    if p.gestor_id is not null and exists (select 1 from public.formulario_blocos where formulario_id = v_form and grupo = 'gestor')
       and not exists (select 1 from public.avaliacoes where rodada_id = rp.rodada_id and avaliado_id = p_pessoa
                        and grupo = 'gestor' and status in ('enviada', 'concluida')) then
      insert into public.avaliacoes (rodada_id, formulario_id, grupo, avaliado_id, avaliador_id)
      values (rp.rodada_id, v_form, 'gestor', p_pessoa, p.gestor_id)
      on conflict (rodada_id, grupo, avaliado_id, avaliador_id) do update
         set formulario_id = excluded.formulario_id, status = 'pendente'
       where public.avaliacoes.status = 'cancelada';
      get diagnostics n = row_count; v_criadas := v_criadas + n;
    end if;
    if not v_assist and exists (select 1 from public.formulario_blocos where formulario_id = v_form and grupo = 'auto') then
      insert into public.avaliacoes (rodada_id, formulario_id, grupo, avaliado_id, avaliador_id)
      values (rp.rodada_id, v_form, 'auto', p_pessoa, p_pessoa)
      on conflict (rodada_id, grupo, avaliado_id, avaliador_id) do update
         set formulario_id = excluded.formulario_id, status = 'pendente'
       where public.avaliacoes.status = 'cancelada';
      get diagnostics n = row_count; v_criadas := v_criadas + n;
    end if;
    if not v_assist and p.gestor_id is not null and exists (select 1 from public.formulario_blocos where formulario_id = v_form and grupo = 'lider')
       and not exists (select 1 from public.rodada_participantes g where g.rodada_id = rp.rodada_id and g.pessoa_id = p.gestor_id and not g.aprovado) then
      insert into public.avaliacoes (rodada_id, formulario_id, grupo, avaliado_id, avaliador_id)
      values (rp.rodada_id, v_form, 'lider', p.gestor_id, p_pessoa)
      on conflict (rodada_id, grupo, avaliado_id, avaliador_id) do update
         set formulario_id = excluded.formulario_id, status = 'pendente'
       where public.avaliacoes.status = 'cancelada';
      get diagnostics n = row_count; v_criadas := v_criadas + n;
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'rodadas', v_rodadas, 'canceladas', v_canceladas, 'criadas', v_criadas);
end $$;

revoke execute on function public.previa_elegibilidade(int) from public, anon;
grant execute on function public.previa_elegibilidade(int) to authenticated;
