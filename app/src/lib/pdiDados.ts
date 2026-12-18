import { supabase, PESSOA_COLS, type Pessoa } from './supabase'
import { carregarLideres, type Diretoria } from './diretorias'
import { acoesDoObjetivo, situacao, type StatusPdi, type TarefaPdi, type SituacaoPdi } from '../components/PdiComum'
import type { Jornada } from '../components/JornadaAvd'

export interface ObjPdi {
  id: string; pessoa_id: string; ano: number; tipo: 'carreira' | 'desenvolvimento'; nome: string; descricao: string | null
  inicio: string; fim: string; carga_horaria: number | null; status: StatusPdi
  tarefas: TarefaPdi[]
}

// Busca tudo em blocos de 1.000 (limite de linhas por consulta do banco)
export async function buscarTudo<T>(consulta: (de: number, ate: number) => PromiseLike<{ data: unknown }>): Promise<T[]> {
  const tudo: T[] = []
  for (let de = 0; ; de += 1000) {
    const { data: d } = await consulta(de, de + 999)
    const l = (d as T[]) ?? []
    tudo.push(...l)
    if (l.length < 1000) return tudo
  }
}

export async function carregarPdi() {
  const [pessoas, objs, lideres] = await Promise.all([
    buscarTudo<Pessoa>((de, ate) => supabase.from('pessoas').select(PESSOA_COLS).order('nome').range(de, ate)),
    buscarTudo<ObjPdi>((de, ate) => supabase.from('pdi_objetivos').select('id, pessoa_id, ano, tipo, nome, descricao, inicio, fim, carga_horaria, status, tarefas:pdi_tarefas(id, ordem, nome, descricao, inicio, fim, status, concluida)').order('inicio').range(de, ate)),
    carregarLideres(),
  ])
  return { pessoas, objs, lideres }
}

// Uma linha por pessoa (ativos + desligados com PDI no ano) e uma linha por ação do ano.
// Objetivo sem tarefas conta como uma ação, com o status do próprio objetivo.
export function montarPdi(pessoas: Pessoa[], objs: ObjPdi[], jornada: Record<string, Jornada>, ano: number, dirDe: (id: string) => Diretoria) {
  const mapa: Record<string, Pessoa> = Object.fromEntries(pessoas.map((p) => [p.id, p]))
  const doAno = objs.filter((o) => o.ano === ano)
  const comPdi = new Set(doAno.map((o) => o.pessoa_id))
  const universo = pessoas.filter((p) => p.ativo || comPdi.has(p.id))
  const linhas = universo.map((p) => {
    const os = doAno.filter((o) => o.pessoa_id === p.id)
    const ts = os.flatMap(acoesDoObjetivo)
    const concl = os.filter((o) => o.status === 'concluido')
    const j = jornada[p.id]
    return {
      p, dir: dirDe(p.id), total: os.length, concluidos: concl.length,
      atrasados: os.filter((o) => situacao(o.status, o.fim) === 'em_atraso').length,
      recomendado: !!j && j.pdi_ano === ano && os.length === 0 && p.ativo, fbAno: j?.ultimo_feedback_ano ?? null,
      horas: os.reduce((s, o) => s + Number(o.carga_horaria ?? 0), 0), horasFeitas: concl.reduce((s, o) => s + Number(o.carga_horaria ?? 0), 0),
      tarefas: ts.length, tarefasFeitas: ts.filter((t) => t.status === 'concluido').length,
      tarefasAtraso: ts.filter((t) => situacao(t.status, t.fim) === 'em_atraso').length,
    }
  })
  const acoes = doAno.flatMap((o) => acoesDoObjetivo(o).map((t) => ({ t, o, p: mapa[o.pessoa_id], s: situacao(t.status, t.fim) as SituacaoPdi })))
    .filter((a) => a.p)
  return { mapa, doAno, linhas, acoes }
}
export type LinhaPdi = ReturnType<typeof montarPdi>['linhas'][number]
export type AcaoPdi = ReturnType<typeof montarPdi>['acoes'][number]
