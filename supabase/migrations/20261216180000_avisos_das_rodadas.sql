-- =====================================================================
-- Avisos das rodadas por e-mail (16/12/2026)
-- O n8n roda uma vez por dia (8h) e chama a função avisos-do-dia, que:
--   1. gera os avisos do dia (gerar_avisos_do_dia), sem repetir o que já saiu;
--   2. devolve a fila pronta (assunto e corpo já montados) para o n8n enviar;
--   3. recebe o resultado de cada envio (registrar_aviso).
-- Avisos: etapa aberta, faltam 7 e 2 dias, prazo vencido (pessoa e gestor) e lembrete
-- pedido pelo RH na tela de Acompanhamento. Começa DESLIGADO: o RH liga na Configuração.
-- =====================================================================

-- ---------- Configuração (uma linha só) ----------
create table if not exists public.avisos_config (
  id boolean primary key default true check (id),
  ativo boolean not null default false,
  email_teste text,
  link_site text not null default 'https://gente-emais.github.io/avaliacao-de-desempenho/',
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references public.pessoas(id)
);
comment on table public.avisos_config is 'Liga/desliga os avisos por e-mail. Com e-mail de teste preenchido, todos os avisos vão só para ele.';
insert into public.avisos_config (id) values (true) on conflict do nothing;
alter table public.avisos_config enable row level security;
create policy leitura on public.avisos_config for select to authenticated using (public.eh_rh());
create policy admin_altera on public.avisos_config for update to authenticated using (public.eh_admin()) with check (public.eh_admin());
create index if not exists avisos_config_atualizado_por_idx on public.avisos_config (atualizado_por);

-- ---------- Modelos de e-mail (editáveis pelo RH) ----------
create table if not exists public.modelos_email (
  tipo text primary key,
  nome text not null,
  quando text not null,
  para text not null,
  assunto text not null,
  corpo text not null,
  ativo boolean not null default true,
  ordem smallint not null default 0,
  atualizado_em timestamptz not null default now()
);
comment on table public.modelos_email is 'Textos dos avisos por e-mail. Campos permitidos: {nome} {rodada} {etapa} {prazo} {dias} {pendencias} {liderados} {link}.';
alter table public.modelos_email enable row level security;
create policy leitura on public.modelos_email for select to authenticated using (public.eh_rh());
create policy admin_altera on public.modelos_email for update to authenticated using (public.eh_admin()) with check (public.eh_admin());

create or replace function public.tg_validar_modelo_email() returns trigger
 language plpgsql set search_path to '' as $function$
declare v_marca text;
begin
  for v_marca in select (regexp_matches(new.assunto || ' ' || new.corpo, '\{[^{}]*\}', 'g'))[1] loop
    if not v_marca = any (array['{nome}','{rodada}','{etapa}','{prazo}','{dias}','{pendencias}','{liderados}','{link}']) then
      raise exception 'O campo % não existe. Use só os campos listados na tela.', v_marca using errcode = '22023';
    end if;
  end loop;
  if btrim(new.assunto) = '' or btrim(new.corpo) = '' then raise exception 'Assunto e texto não podem ficar vazios'; end if;
  new.atualizado_em := now();
  return new;
end $function$;
drop trigger if exists validar on public.modelos_email;
create trigger validar before insert or update on public.modelos_email for each row execute function public.tg_validar_modelo_email();

insert into public.modelos_email (tipo, nome, quando, para, ordem, assunto, corpo) values
('etapa_aberta', 'Etapa aberta', 'Na manhã seguinte à abertura de uma etapa', 'Quem tem tarefa na etapa', 1,
 'Avaliação de Desempenho: {etapa} está aberta',
 E'Olá, {nome}.\n\nComeçou a etapa {etapa} da rodada {rodada}. O prazo vai até {prazo}.\n\nO que você precisa fazer:\n{pendencias}\nAcesse o sistema: {link}\n\nSe ainda não criou a sua senha, clique em "Primeiro acesso ou esqueci a senha", digite o seu CPF e use o código que chega no seu e-mail.\n\nGente e Gestão'),
('lembrete_prazo', 'Prazo chegando', '7 e 2 dias antes do fim da etapa', 'Quem ainda tem pendência', 2,
 'Faltam {dias} dias: {etapa} da {rodada}',
 E'Olá, {nome}.\n\nFaltam {dias} dias para o fim da etapa {etapa} da rodada {rodada} (prazo: {prazo}).\n\nAinda está pendente:\n{pendencias}\nAcesse o sistema: {link}\n\nGente e Gestão'),
('prazo_vencido', 'Prazo vencido', '1 e 8 dias depois do fim da etapa', 'Quem ainda tem pendência', 3,
 'Prazo encerrado: {etapa} da {rodada}',
 E'Olá, {nome}.\n\nO prazo da etapa {etapa} da rodada {rodada} terminou em {prazo} e ainda há pendências no seu nome:\n{pendencias}\nConclua o quanto antes pelo sistema: {link}\n\nGente e Gestão'),
('prazo_vencido_gestor', 'Prazo vencido (aviso ao gestor)', '1 e 8 dias depois do fim da etapa', 'Gestor de quem está com pendência', 4,
 'Sua equipe tem pendências vencidas na {rodada}',
 E'Olá, {nome}.\n\nO prazo da etapa {etapa} da rodada {rodada} terminou em {prazo} e estas pessoas da sua equipe ainda têm pendências:\n{liderados}\nVale um lembrete direto a elas. Acompanhe pelo sistema: {link}\n\nGente e Gestão'),
('lembrete_manual', 'Lembrete do RH', 'Quando o RH clica em Enviar lembrete, no Acompanhamento', 'Pessoa escolhida pelo RH', 5,
 'Lembrete: você tem pendências na {rodada}',
 E'Olá, {nome}.\n\nPassando para lembrar que você tem pendências na rodada {rodada}:\n{pendencias}\nAcesse o sistema: {link}\n\nGente e Gestão')
on conflict (tipo) do nothing;

-- ---------- Funções internas ----------
create or replace function public._escapar_html(p text) returns text
 language sql immutable set search_path to '' as $function$
  select replace(replace(replace(replace(coalesce(p, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;')
$function$;

-- Tarefas pendentes de cada pessoa nas rodadas abertas, ligadas à etapa a que pertencem.
create or replace function public._tarefas_pendentes()
 returns table(rodada_id uuid, rodada_nome text, etapa_id integer, etapa_codigo text, etapa_nome text,
               inicio date, fim date, etapa_aberta boolean, destinatario_id uuid, descricao text)
 language sql stable security definer set search_path to '' as $function$
  with base as (
    -- avaliações a preencher (autoavaliação, gestor, líder, pares, contratação, feedback)
    select a.rodada_id, a.avaliador_id as dest,
           case r.tipo::text
             when 'avaliativo' then case when a.grupo::text = 'gestor' then 'avaliacao' else 'autoavaliacao' end
             when 'contratacao' then 'preenchimento'
             else case when a.grupo::text = 'gestor' then 'registro' else 'resposta' end end as codigo,
           case
             when r.tipo::text = 'avaliativo' and a.grupo::text = 'auto' then 'Sua autoavaliação e pré-work'
             when r.tipo::text = 'avaliativo' and a.grupo::text = 'gestor' then 'Avaliação de ' || av.nome
             when r.tipo::text = 'avaliativo' and a.grupo::text = 'lider' then 'Avaliar o seu líder (' || av.nome || ')'
             when r.tipo::text = 'avaliativo' and a.grupo::text = 'par' then 'Avaliar ' || av.nome || ' (par)'
             when r.tipo::text = 'contratacao' then 'Contratação de Desempenho de ' || av.nome
             when a.grupo::text = 'gestor' then 'Feedback de ' || av.nome
             else 'Responder ao feedback que você recebeu' end as descricao
      from public.avaliacoes a
      join public.rodadas r on r.id = a.rodada_id and r.status = 'aberta' and not r.somente_leitura
      join public.pessoas av on av.id = a.avaliado_id
     where a.status in ('pendente', 'em_andamento')
       and (r.tipo::text <> 'feedback' or a.grupo::text <> 'auto' or exists (
             select 1 from public.avaliacoes g where g.rodada_id = a.rodada_id and g.avaliado_id = a.avaliado_id
                and g.grupo = 'gestor' and g.status = 'concluida'))
    union all
    -- revisões do gestor acima
    select a.rodada_id, ad.gestor_id, 'revisao',
           'Revisar a avaliação de ' || av.nome || ' (feita por ' || ad.nome || ')'
      from public.avaliacoes a
      join public.rodadas r on r.id = a.rodada_id and r.status = 'aberta' and not r.somente_leitura and r.tipo = 'avaliativo'
      join public.pessoas ad on ad.id = a.avaliador_id
      join public.pessoas av on av.id = a.avaliado_id
     where a.grupo = 'gestor' and a.status = 'enviada' and ad.gestor_id is not null
    union all
    -- aceites da contratação (no acesso assistido, o gestor marca pela pessoa)
    select a.rodada_id, case when rp.acesso_assistido then rp.gestor_id else a.avaliado_id end, 'aceite',
           case when rp.acesso_assistido then 'Dar o aceite na contratação de ' || rp.nome || ' (você marca por ele)'
                else 'Dar o aceite na sua Contratação de Desempenho' end
      from public.avaliacoes a
      join public.rodadas r on r.id = a.rodada_id and r.status = 'aberta' and not r.somente_leitura and r.tipo = 'contratacao'
      join public.rodada_participantes rp on rp.rodada_id = a.rodada_id and rp.pessoa_id = a.avaliado_id
     where a.grupo = 'gestor' and a.status = 'concluida'
       and not exists (select 1 from public.aceites x where x.avaliacao_id = a.id)
  )
  select b.rodada_id, r.nome, e.id, e.codigo, e.nome, e.inicio, e.fim, e.status = 'aberta', b.dest, b.descricao
    from base b
    join public.rodadas r on r.id = b.rodada_id
    join public.rodada_etapas e on e.rodada_id = b.rodada_id and e.codigo = b.codigo
    join public.pessoas p on p.id = b.dest and p.ativo
   where b.dest is not null
$function$;

-- Monta assunto e corpo de um aviso. Devolve null se o modelo estiver desligado.
create or replace function public._montar_aviso(p_tipo text, p_dest uuid, p_vars jsonb)
 returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  m public.modelos_email; p public.pessoas; cfg public.avisos_config;
  v_assunto text; v_corpo text; c record; v_para text; v_aviso_teste text := '';
begin
  select * into m from public.modelos_email where tipo = p_tipo and ativo;
  if m.tipo is null then return null; end if;
  select * into p from public.pessoas where id = p_dest;
  select * into cfg from public.avisos_config where id;
  v_assunto := m.assunto;
  v_corpo := public._escapar_html(m.corpo);
  for c in select * from jsonb_each_text(p_vars || jsonb_build_object('nome', initcap(split_part(coalesce(p.nome, ''), ' ', 1)))) loop
    if c.key in ('pendencias', 'liderados') then continue; end if;
    v_assunto := replace(v_assunto, '{' || c.key || '}', coalesce(c.value, ''));
    v_corpo := replace(v_corpo, '{' || c.key || '}', public._escapar_html(c.value));
  end loop;
  v_assunto := regexp_replace(replace(replace(replace(v_assunto, '{link}', cfg.link_site), '{pendencias}', ''), '{liderados}', ''), '[\r\n]+', ' ', 'g');
  v_corpo := replace(v_corpo, '{pendencias}', coalesce(p_vars->>'pendencias', ''));
  v_corpo := replace(v_corpo, '{liderados}', coalesce(p_vars->>'liderados', ''));
  v_corpo := replace(v_corpo, '{link}', '<a href="' || public._escapar_html(cfg.link_site) || '" style="color:#006666;font-weight:bold">' || public._escapar_html(cfg.link_site) || '</a>');
  v_corpo := replace(v_corpo, E'\n', '<br>');
  -- listas já vêm em HTML: tira o <br> logo depois delas
  v_corpo := replace(v_corpo, '</ul><br>', '</ul>');

  if nullif(btrim(cfg.email_teste), '') is not null then
    v_para := lower(btrim(cfg.email_teste));
    v_aviso_teste := '<p style="background:#fff1e0;color:#8a4a12;padding:8px 12px;border-radius:6px">TESTE: em produção este e-mail iria para '
                     || public._escapar_html(coalesce(p.email, 'pessoa sem e-mail')) || ' (' || public._escapar_html(p.nome) || ').</p>';
    v_assunto := '[TESTE] ' || v_assunto;
  elsif p.email is null or p.email_ficticio then
    return jsonb_build_object('sem_email', true);
  else
    v_para := lower(p.email);
  end if;

  return jsonb_build_object('email', v_para, 'assunto', v_assunto,
    'corpo_html', '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#1d2f2c;max-width:560px">'
                  || v_aviso_teste || v_corpo || '</div>');
end $function$;

create or replace function public._lista_html(p_itens text[]) returns text
 language sql immutable set search_path to '' as $function$
  select '<ul style="margin:6px 0 12px 0;padding-left:20px">' ||
         coalesce(string_agg('<li>' || public._escapar_html(i) || '</li>', ''), '') || '</ul>'
    from unnest(p_itens) i
$function$;

-- Grava um aviso na fila (sem repetir a chave). Pessoa sem e-mail fica registrada como ignorada.
create or replace function public._enfileirar_aviso(p_tipo text, p_chave text, p_dest uuid, p_rodada uuid, p_vars jsonb)
 returns integer language plpgsql security definer set search_path to '' as $function$
declare v jsonb; n int;
begin
  if exists (select 1 from public.notificacoes where chave = p_chave) then return 0; end if;
  v := public._montar_aviso(p_tipo, p_dest, p_vars);
  if v is null then return 0; end if; -- modelo desligado
  insert into public.notificacoes (tipo, destinatario_id, rodada_id, chave, payload, status, erro)
  values (p_tipo, p_dest, p_rodada, p_chave, coalesce(v, '{}'::jsonb) || jsonb_build_object('vars', p_vars),
          case when v ? 'sem_email' then 'ignorado' else 'pendente' end,
          case when v ? 'sem_email' then 'Pessoa sem e-mail real no cadastro' end)
  on conflict (chave) do nothing;
  get diagnostics n = row_count;
  return n;
end $function$;

-- ---------- Avisos do dia ----------
create or replace function public.gerar_avisos_do_dia(p_hoje date default null)
 returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  cfg public.avisos_config;
  hoje date := coalesce(p_hoje, (now() at time zone 'America/Sao_Paulo')::date);
  g record; n_abertura int := 0; n_lembrete int := 0; n_vencido int := 0; n_gestor int := 0; n_manual int := 0;
  vars jsonb; lm record; itens text[];
begin
  select * into cfg from public.avisos_config where id;
  if not cfg.ativo and nullif(btrim(cfg.email_teste), '') is null then
    return jsonb_build_object('desligado', true);
  end if;

  drop table if exists pg_temp._t;
  create temp table _t on commit drop as select * from public._tarefas_pendentes();

  for g in
    select t.rodada_id, t.rodada_nome, t.etapa_id, t.etapa_nome, t.inicio, t.fim, t.destinatario_id,
           array_agg(t.descricao order by t.descricao) as itens
      from _t t where t.etapa_aberta
     group by 1, 2, 3, 4, 5, 6, 7
  loop
    vars := jsonb_build_object('rodada', g.rodada_nome, 'etapa', g.etapa_nome, 'prazo', to_char(g.fim, 'DD/MM/YYYY'),
                               'dias', (g.fim - hoje)::text, 'pendencias', public._lista_html(g.itens));
    if hoje between g.inicio and g.fim then -- etapa já vencida não recebe "etapa aberta", só "prazo vencido"
      n_abertura := n_abertura + public._enfileirar_aviso('etapa_aberta', 'abertura:' || g.etapa_id || ':' || g.destinatario_id, g.destinatario_id, g.rodada_id, vars);
    end if;
    -- lembrete só depois que o aviso de abertura já saiu (não manda os dois no mesmo dia)
    if (g.fim - hoje) in (7, 2) and exists (
         select 1 from public.notificacoes where chave = 'abertura:' || g.etapa_id || ':' || g.destinatario_id and criado_em::date < hoje) then
      n_lembrete := n_lembrete + public._enfileirar_aviso('lembrete_prazo', 'lembrete:' || g.etapa_id || ':' || (g.fim - hoje) || ':' || g.destinatario_id, g.destinatario_id, g.rodada_id, vars);
    end if;
    if (hoje - g.fim) in (1, 8) then
      n_vencido := n_vencido + public._enfileirar_aviso('prazo_vencido', 'vencido:' || g.etapa_id || ':' || (hoje - g.fim) || ':' || g.destinatario_id, g.destinatario_id, g.rodada_id, vars);
    end if;
  end loop;

  -- gestor de quem está com prazo vencido (uma mensagem por gestor e etapa)
  for g in
    select t.rodada_id, t.rodada_nome, t.etapa_id, t.etapa_nome, t.fim, p.gestor_id,
           array_agg(distinct p.nome || ' (' || x.qtd || ' pendência' || case when x.qtd > 1 then 's' else '' end || ')') as itens
      from _t t
      join public.pessoas p on p.id = t.destinatario_id and p.gestor_id is not null
      join lateral (select count(*) qtd from _t y where y.etapa_id = t.etapa_id and y.destinatario_id = t.destinatario_id) x on true
     where t.etapa_aberta and (hoje - t.fim) in (1, 8)
     group by 1, 2, 3, 4, 5, 6
  loop
    vars := jsonb_build_object('rodada', g.rodada_nome, 'etapa', g.etapa_nome, 'prazo', to_char(g.fim, 'DD/MM/YYYY'),
                               'dias', (hoje - g.fim)::text, 'liderados', public._lista_html(g.itens));
    n_gestor := n_gestor + public._enfileirar_aviso('prazo_vencido_gestor', 'vencido_gestor:' || g.etapa_id || ':' || (hoje - g.fim) || ':' || g.gestor_id, g.gestor_id, g.rodada_id, vars);
  end loop;

  -- lembretes pedidos pelo RH no Acompanhamento (entram na fila sem texto; aqui ganham o texto)
  for lm in select n.id, n.destinatario_id, n.rodada_id from public.notificacoes n
             where n.tipo = 'lembrete_manual' and n.status = 'pendente' and not (n.payload ? 'email') loop
    select array_agg(distinct t.descricao) into itens from _t t where t.rodada_id = lm.rodada_id and t.destinatario_id = lm.destinatario_id;
    if itens is null then
      update public.notificacoes set status = 'ignorado', erro = 'Sem pendências na rodada' where id = lm.id;
      continue;
    end if;
    vars := jsonb_build_object('rodada', (select nome from public.rodadas where id = lm.rodada_id), 'etapa', '', 'prazo', '', 'dias', '',
                               'pendencias', public._lista_html(itens));
    with m as (select public._montar_aviso('lembrete_manual', lm.destinatario_id, vars) v)
    update public.notificacoes n set
      payload = coalesce(m.v, '{}'::jsonb) || jsonb_build_object('vars', vars),
      status = case when m.v is null then 'ignorado' when m.v ? 'sem_email' then 'ignorado' else 'pendente' end,
      erro = case when m.v is null then 'Modelo desligado' when m.v ? 'sem_email' then 'Pessoa sem e-mail real no cadastro' end
      from m where n.id = lm.id;
    n_manual := n_manual + 1;
  end loop;

  return jsonb_build_object('hoje', hoje, 'teste', nullif(btrim(cfg.email_teste), '') is not null,
    'etapa_aberta', n_abertura, 'lembrete_prazo', n_lembrete, 'prazo_vencido', n_vencido,
    'prazo_vencido_gestor', n_gestor, 'lembrete_manual', n_manual);
end $function$;

-- Fila pronta para o n8n enviar.
create or replace function public.avisos_pendentes(p_limite integer default 300)
 returns table(id bigint, email text, assunto text, corpo_html text)
 language sql stable security definer set search_path to '' as $function$
  select n.id, n.payload->>'email', n.payload->>'assunto', n.payload->>'corpo_html'
    from public.notificacoes n
   where n.status = 'pendente' and n.payload ? 'email'
   order by n.criado_em, n.id
   limit greatest(1, least(coalesce(p_limite, 300), 1000))
$function$;

create or replace function public.registrar_aviso(p_id bigint, p_ok boolean, p_erro text default null)
 returns void language sql security definer set search_path to '' as $function$
  update public.notificacoes
     set status = case when p_ok then 'enviado' else 'erro' end,
         enviado_em = case when p_ok then now() end,
         erro = case when p_ok then null else left(coalesce(p_erro, 'Falha no envio'), 500) end
   where id = p_id and status in ('pendente', 'erro')
$function$;

-- ---------- Para a tela do RH ----------
-- Prévia de um modelo com dados de exemplo (não envia nada).
create or replace function public.previa_aviso(p_tipo text, p_assunto text, p_corpo text)
 returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare cfg public.avisos_config; v_assunto text := p_assunto; v_corpo text; c record; vars jsonb;
begin
  if not public.eh_rh() then raise exception 'Apenas o RH'; end if;
  select * into cfg from public.avisos_config where id;
  vars := jsonb_build_object('nome', 'Maria', 'rodada', 'Ciclo Avaliativo 2027', 'etapa', 'Autoavaliação e pré-work',
                             'prazo', '15/03/2027', 'dias', '7');
  v_corpo := public._escapar_html(p_corpo);
  for c in select * from jsonb_each_text(vars) loop
    v_assunto := replace(v_assunto, '{' || c.key || '}', c.value);
    v_corpo := replace(v_corpo, '{' || c.key || '}', public._escapar_html(c.value));
  end loop;
  v_corpo := replace(v_corpo, '{pendencias}', public._lista_html(array['Sua autoavaliação e pré-work', 'Avaliar o seu líder (João Exemplo)']));
  v_corpo := replace(v_corpo, '{liderados}', public._lista_html(array['Ana Exemplo (2 pendências)', 'Carlos Exemplo (1 pendência)']));
  v_corpo := replace(v_corpo, '{link}', '<a href="' || public._escapar_html(cfg.link_site) || '" style="color:#006666;font-weight:bold">' || public._escapar_html(cfg.link_site) || '</a>');
  v_corpo := replace(replace(v_corpo, E'\n', '<br>'), '</ul><br>', '</ul>');
  v_assunto := replace(replace(replace(v_assunto, '{link}', cfg.link_site), '{pendencias}', ''), '{liderados}', '');
  return jsonb_build_object('assunto', v_assunto, 'corpo_html',
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#1d2f2c">' || v_corpo || '</div>');
end $function$;

-- Histórico dos avisos (últimos dias) e totais por situação.
create or replace function public.avisos_historico(p_dias integer default 30)
 returns jsonb language sql stable security definer set search_path to '' as $function$
  select case when public.eh_rh() then jsonb_build_object(
    'totais', (select coalesce(jsonb_object_agg(status, qtd), '{}'::jsonb) from (
                 select n.status, count(*) qtd from public.notificacoes n
                  where n.criado_em > now() - make_interval(days => greatest(1, p_dias)) and n.tipo <> 'codigo_acesso'
                  group by n.status) s),
    'itens', (select coalesce(jsonb_agg(x order by x.criado_em desc), '[]'::jsonb) from (
                 select n.id, n.tipo, n.status, n.erro, n.criado_em, n.enviado_em, p.nome, n.payload->>'assunto' as assunto
                   from public.notificacoes n left join public.pessoas p on p.id = n.destinatario_id
                  where n.criado_em > now() - make_interval(days => greatest(1, p_dias)) and n.tipo <> 'codigo_acesso'
                  order by n.criado_em desc limit 300) x))
  end
$function$;

-- ---------- Permissões ----------
revoke execute on function public._escapar_html(text), public._tarefas_pendentes(), public._montar_aviso(text, uuid, jsonb),
  public._lista_html(text[]), public._enfileirar_aviso(text, text, uuid, uuid, jsonb), public.gerar_avisos_do_dia(date),
  public.avisos_pendentes(integer), public.registrar_aviso(bigint, boolean, text), public.tg_validar_modelo_email()
  from public, anon, authenticated;
grant execute on function public.gerar_avisos_do_dia(date), public.avisos_pendentes(integer),
  public.registrar_aviso(bigint, boolean, text) to service_role;
revoke execute on function public.previa_aviso(text, text, text), public.avisos_historico(integer) from public, anon;
grant execute on function public.previa_aviso(text, text, text), public.avisos_historico(integer) to authenticated;
