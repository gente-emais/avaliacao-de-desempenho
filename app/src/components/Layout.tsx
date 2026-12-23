import { Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { iniciais } from '../lib/format'
import { INICIO_VISAO, NOME_VISAO, guardarVisao, opcoesVisao, visaoAtual, visaoDoCaminho, type Visao } from '../lib/visao'

const PAPEL: Record<string, string> = { admin_rh: 'RH administrador', participante: '' }

export default function Layout() {
  const { eu, ehRh, ehAdmin, temEquipe, sair } = useAuth()
  const { pathname, search } = useLocation()
  const nav = useNavigate()
  const opcoes = opcoesVisao(temEquipe, ehRh)
  const visao = visaoAtual(opcoes, pathname, search)
  const [trocou] = useState(() => { try { const v = sessionStorage.getItem('troca-login'); sessionStorage.removeItem('troca-login'); return !!v } catch { return false } })

  // A página aberta define a visão (ex.: /rh é sempre Gente e Gestão); guarda para as páginas comuns.
  useEffect(() => { const v = visaoDoCaminho(pathname, search); if (v && opcoes.includes(v)) guardarVisao(v) }, [pathname, search, opcoes.join()])

  function trocar(v: Visao) { guardarVisao(v); nav(INICIO_VISAO[v]) }
  async function sairDaConta() { guardarVisao(null); await sair() }

  return (
    <div className={`app visao-${visao}`}>
      <header className="topo">
        <Link to={opcoes.length > 1 ? '/visoes' : '/'} className="topo-marca" aria-label="Avaliação de Desempenho: início">
          <img src={`${import.meta.env.BASE_URL}logo-emais.png`} alt="Emais" />
          <span>Avaliação de Desempenho</span>
        </Link>
        {opcoes.length > 1 && (
          <nav className="trocar-visao" aria-label="Trocar de visão">
            {opcoes.map((v) => (
              <button key={v} type="button" className={`visao-${v}`} aria-current={v === visao ? 'page' : undefined} onClick={() => trocar(v)}>{NOME_VISAO[v]}</button>
            ))}
          </nav>
        )}
        <div className="topo-usuario">
          <span className="avatar-topo" aria-hidden="true">{iniciais(eu?.nome ?? '')}</span>
          <span className="topo-nome"><strong>{eu?.nome}</strong>{eu && PAPEL[eu.papel] && <small>{PAPEL[eu.papel]}</small>}</span>
          <button type="button" className="pequeno" onClick={sairDaConta}>Sair</button>
        </div>
      </header>

      <div className="corpo">
        <aside className="menu-lateral">
          {visao === 'colaborador' && (
            <nav className="nav" aria-label="Visão do colaborador">
              <span className="nav-titulo">Meu espaço</span>
              <NavLink to="/" end>Início</NavLink>
              <NavLink to="/diario">Diário de bordo</NavLink>
              <NavLink to="/resultado">Meu resultado</NavLink>
              <NavLink to="/pdi">Meu PDI</NavLink>
              <NavLink to="/one-a-one">One a One</NavLink>
            </nav>
          )}
          {visao === 'gestor' && (
            <nav className="nav" aria-label="Visão do gestor">
              <span className="nav-titulo">Minha equipe</span>
              <NavLink to="/gestor" end>Tarefas da equipe</NavLink>
              <NavLink to="/equipe">Pessoas da equipe</NavLink>
              <NavLink to="/gestor/evolucao">Evolução da equipe</NavLink>
              <NavLink to="/gestor/diario">Diário da equipe</NavLink>
              <NavLink to="/pdi">PDI da equipe</NavLink>
              <NavLink to="/one-a-one">One a One</NavLink>
            </nav>
          )}
          {visao === 'rh' && (
            <nav className="nav" aria-label="Visão Gente e Gestão">
              <span className="nav-titulo">Gente e Gestão</span>
              <NavLink to="/rh" end>Painel · Rodadas</NavLink>
              <NavLink to="/rh/desenvolvimento">Painel · Desenvolvimento</NavLink>
              <NavLink to="/rh/rodadas">Rodadas e resultados</NavLink>
              <NavLink to="/rh/pdi">PDI dos colaboradores</NavLink>
              <NavLink to="/rh/sucessao">Programa de Sucessão</NavLink>
              <NavLink to="/rh/pessoas">Base de colaboradores</NavLink>
              <NavLink to="/rh/organograma">Organograma</NavLink>
              {ehAdmin && <NavLink to="/rh/configuracao">Configuração</NavLink>}
            </nav>
          )}
        </aside>
        <main className="conteudo">
          {trocou && <div className="aviso pend">Outra aba deste navegador entrou com outro login. Esta janela agora está como <strong>{eu?.nome}</strong>. Para testar vários usuários ao mesmo tempo, use uma janela anônima ou outro navegador para cada login.</div>}
          <Suspense fallback={<p className="muted">Carregando…</p>}><Outlet /></Suspense>
        </main>
      </div>
    </div>
  )
}
