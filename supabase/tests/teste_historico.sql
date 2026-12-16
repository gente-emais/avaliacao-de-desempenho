-- Histórico da Mindsight (migração 20261216210000). Roda depois de teste_fluxo.sql.
reset role;
select pg_temp.como('00000000-0000-0000-0000-000000000001');
do $$
declare i uuid; r jsonb;
begin
  i := public.historico_iniciar('avaliativo');
  perform public.historico_carregar(i, 1, $j$[
    {"cpf_avaliado":"993.518.190-19","nome_avaliado":"Mariana Analista","cpf_avaliador":"628.194.821-12","nome_avaliador":"Rafael","grupo":"Time","bloco":"Postura de Dono","pergunta":"Assume","tipo":"Múltipla escolha","resposta":"Consolidado","nota":"4.0","classificacao":"Consolidado","ordem":"1"},
    {"cpf_avaliado":"993.518.190-19","nome_avaliado":"Mariana Analista","cpf_avaliador":"628.194.821-12","nome_avaliador":"Rafael","grupo":"Time","bloco":"Postura de Dono","pergunta":"Entrega","tipo":"Múltipla escolha","resposta":"Desenvolvido","nota":"3.0","classificacao":"Desenvolvido","ordem":"2"},
    {"cpf_avaliado":"993.518.190-19","nome_avaliado":"Mariana Analista","cpf_avaliador":"628.194.821-12","nome_avaliador":"Rafael","grupo":"Time","bloco":"Pré Work","pergunta":"Escolaridade","tipo":"Múltipla escolha","resposta":"Pós","nota":"9","classificacao":"-","ordem":"1"},
    {"cpf_avaliado":"993.518.190-19","nome_avaliado":"Mariana Analista","cpf_avaliador":"993.518.190-19","nome_avaliador":"Mariana","grupo":"Auto-avaliação","bloco":"Postura de Dono","pergunta":"Assume","tipo":"Múltipla escolha","resposta":"Desenvolvido","nota":"3","classificacao":"Desenvolvido","ordem":"1"},
    {"cpf_avaliado":"628.194.821-12","nome_avaliado":"Rafael Coordenador","cpf_avaliador":"993.518.190-19","nome_avaliador":"Mariana","grupo":"Gestor","bloco":"Avaliação do Gestor","pergunta":"Inspira?","tipo":"Múltipla escolha","resposta":"Sim","nota":"0","classificacao":"-","ordem":"1"},
    {"cpf_avaliado":"529.982.247-25","nome_avaliado":"Ex Colaborador","cpf_avaliador":"628.194.821-12","nome_avaliador":"Rafael","grupo":"Time","bloco":"Foco","pergunta":"Cliente","tipo":"Múltipla escolha","resposta":"Em desenvolvimento","nota":"2","classificacao":"Em desenvolvimento","ordem":"1"}
  ]$j$::jsonb);
  r := public.historico_previa(i, 'Ciclo Avaliativo 2025 (teste)');
  raise notice 'H1 previa: avaliados % fora % faixas %', r ->> 'avaliados', r ->> 'fora_da_base', r -> 'faixas';
  r := public.historico_gravar(i, 'Ciclo Avaliativo 2025 (teste)', 2025);
  raise notice 'H2 gravou: %', r;
end $$;
reset role;
select 'H3 resultado ' || p.nome || ' ' || x.nota_final || ' ' || x.faixa_nome || ' auto ' || coalesce(x.nota_autoavaliacao::text, '-')
  from public.resultados x join public.pessoas p on p.id = x.pessoa_id join public.rodadas r on r.id = x.rodada_id
 where r.nome = 'Ciclo Avaliativo 2025 (teste)' order by p.nome;
select pg_temp.como('00000000-0000-0000-0000-000000000005'); -- Mariana
select 'H4 mariana vê do próprio histórico: ' || string_agg(grupo || '=' || n, ', ' order by grupo)
  from (select grupo, count(*) n from public.historico_respostas h where h.avaliado_id = (select id from public.pessoas where nome = 'Mariana Analista') group by grupo) x;
select 'H5 mariana vê o que escreveu do gestor: ' || count(*) from public.historico_respostas where grupo = 'lider';
reset role;
select pg_temp.como('00000000-0000-0000-0000-000000000004'); -- Rafael (gestor)
select 'H6 rafael NÃO vê avaliação de líder sobre ele: ' || count(*) from public.historico_respostas where grupo = 'lider';
reset role;
