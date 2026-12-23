import { useSearchParams } from 'react-router-dom'
import ImportarBase from './ImportarBase'
import ImportarResultados from './ImportarResultados'
import ImportarPdi from '../../../components/ImportarPdi'
import ImportarSucessao from '../../../components/ImportarSucessao'

// Todas as importações do sistema num lugar só: base de colaboradores, rodadas (resultados e respostas) e PDI.
const TIPOS = [
  { id: 'base', nome: 'Base de colaboradores', texto: 'Planilha com CPF, nome, cargo, área, perfil e gestores. Atualiza o cadastro e o organograma.' },
  { id: 'rodadas', nome: 'Rodadas anteriores', texto: 'Resultados ou exportação detalhada da Mindsight de Contratação, Ciclo Avaliativo e Ciclo de Feedback. A rodada entra como histórica.' },
  { id: 'pdi', nome: 'PDI', texto: 'Exportação de objetivos e de tarefas do PDI da Mindsight, por rodada (ano).' },
  { id: 'cargos', nome: 'Cargos críticos (Sucessão)', texto: 'Planilha de mapeamento: cargo, setor, nível e a pontuação nos 6 critérios de criticidade.' },
  { id: 'indicados', nome: 'Indicados (Sucessão)', texto: 'Planilha de indicados de ciclos feitos na Mindsight: nome, gestor e área.' },
  { id: 'teste', nome: 'Teste Mindsight (Sucessão)', texto: 'Resultado do teste dos indicados: Match, fit cultural e atributos, por ciclo da AVD.' },
] as const

export default function Importacoes() {
  const [params, setParams] = useSearchParams()
  const tipo = params.get('tipo') ?? 'base'
  const atual = TIPOS.find((t) => t.id === tipo) ?? TIPOS[0]
  return (
    <>
      <div className="grade" style={{ ['--min' as string]: '220px' }}>
        {TIPOS.map((t) => (
          <button key={t.id} type="button" className="card kpi-botao" aria-pressed={atual.id === t.id} style={{ textAlign: 'left', alignItems: 'flex-start', gap: 6 }}
            onClick={() => setParams({ aba: 'importar', tipo: t.id })}>
            <strong style={{ fontSize: 16 }}>{t.nome}</strong>
            <span className="muted" style={{ fontWeight: 400 }}>{t.texto}</span>
          </button>
        ))}
      </div>
      {atual.id === 'base' && <ImportarBase />}
      {atual.id === 'rodadas' && <ImportarResultados />}
      {atual.id === 'pdi' && <ImportarPdi />}
      {(atual.id === 'cargos' || atual.id === 'teste' || atual.id === 'indicados') && <ImportarSucessao key={atual.id} tipo={atual.id} />}
    </>
  )
}
