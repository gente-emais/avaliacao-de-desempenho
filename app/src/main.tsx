import React, { Suspense, lazy } from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import './styles.css'
import { AuthProvider, senhaPendente, useAuth } from './lib/auth'
import Layout from './components/Layout'
import Login from './pages/Login'
import DefinirSenha from './pages/DefinirSenha'
import PrimeiroAcesso from './pages/PrimeiroAcesso'
import Inicio from './pages/participante/Inicio'
import Equipe from './pages/participante/Equipe'
import Formulario from './pages/participante/Formulario'
import Diario from './pages/participante/Diario'
import MeuResultado from './pages/participante/MeuResultado'
import Pdi from './pages/participante/Pdi'
import OneAOne from './pages/participante/OneAOne'
const Pessoas = lazy(() => import('./pages/rh/Pessoas'))
const Rodadas = lazy(() => import('./pages/rh/Rodadas'))
const Acompanhamento = lazy(() => import('./pages/rh/Acompanhamento'))
const Resultados = lazy(() => import('./pages/rh/Resultados'))
const Configuracao = lazy(() => import('./pages/rh/Configuracao'))
const PainelRodadas = lazy(() => import('./pages/rh/PainelRodadas'))
const PainelDesenvolvimento = lazy(() => import('./pages/rh/PainelDesenvolvimento'))
const Sucessao = lazy(() => import('./pages/rh/Sucessao'))
const PdiColaboradores = lazy(() => import('./pages/rh/PdiColaboradores'))
const Organograma = lazy(() => import('./pages/rh/Organograma'))
const EvolucaoEquipe = lazy(() => import('./pages/participante/EvolucaoEquipe'))
import Visoes from './pages/Visoes'
import { opcoesVisao, visaoGuardada } from './lib/visao'

function Protegido({ rh, gestor, children }: { rh?: boolean; gestor?: boolean; children: React.ReactNode }) {
  const { carregando, sessao, eu, ehRh, temEquipe } = useAuth()
  const { pathname } = useLocation()
  if (carregando) return <div className="login"><div className="card">Carregando…</div></div>
  if (!sessao) return <Navigate to="/login" replace />
  // Entrou pelo código e ainda não criou a senha: termina isso antes de usar o sistema.
  if (senhaPendente()) return <Navigate to="/definir-senha" replace />
  if (!eu) return (
    <div className="login"><div className="card">
      <h2>Acesso sem cadastro</h2>
      <p className="muted">Seu login não está vinculado a nenhuma pessoa ativa. Fale com o time de Gente e Gestão.</p>
    </div></div>
  )
  if (rh && !ehRh) return <Navigate to="/" replace />
  if (gestor && !temEquipe) return <Navigate to="/" replace />
  // Mais de uma visão e nenhuma escolhida nesta aba: passa pela tela de escolha (só ao abrir o início).
  if (pathname === '/' && opcoesVisao(temEquipe, ehRh).length > 1 && !visaoGuardada()) return <Navigate to="/visoes" replace />
  return <>{children}</>
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AuthProvider>
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
        <Suspense fallback={null}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/primeiro-acesso" element={<PrimeiroAcesso />} />
          <Route path="/definir-senha" element={<DefinirSenha />} />
          <Route path="/visoes" element={<Protegido><Visoes /></Protegido>} />
          <Route element={<Protegido><Layout /></Protegido>}>
            <Route index element={<Inicio visao="colaborador" />} />
            <Route path="gestor" element={<Protegido gestor><Inicio visao="gestor" /></Protegido>} />
            <Route path="gestor/diario" element={<Protegido gestor><Diario key="equipe" equipe /></Protegido>} />
            <Route path="gestor/evolucao" element={<Protegido gestor><EvolucaoEquipe /></Protegido>} />
            <Route path="autoavaliacao" element={<Navigate to="/?aba=avaliativo" replace />} />
            <Route path="diario" element={<Diario />} />
            <Route path="equipe" element={<Equipe />} />
            <Route path="avaliacao/:id" element={<Formulario />} />
            <Route path="resultado" element={<MeuResultado />} />
            <Route path="pdi" element={<Pdi />} />
            <Route path="one-a-one" element={<OneAOne />} />
            <Route path="rh" element={<Protegido rh><PainelRodadas /></Protegido>} />
            <Route path="rh/desenvolvimento" element={<Protegido rh><PainelDesenvolvimento /></Protegido>} />
            <Route path="rh/pessoas" element={<Protegido rh><Pessoas /></Protegido>} />
            <Route path="rh/rodadas" element={<Protegido rh><Rodadas /></Protegido>} />
            <Route path="rh/acompanhamento" element={<Protegido rh><Acompanhamento /></Protegido>} />
            <Route path="rh/resultados" element={<Protegido rh><Resultados /></Protegido>} />
            <Route path="rh/pdi" element={<Protegido rh><PdiColaboradores /></Protegido>} />
            <Route path="rh/sucessao" element={<Protegido rh><Sucessao /></Protegido>} />
            <Route path="rh/organograma" element={<Protegido rh><Organograma /></Protegido>} />
            <Route path="rh/estrategico" element={<Navigate to="/rh" replace />} />
            <Route path="rh/configuracao" element={<Protegido rh><Configuracao /></Protegido>} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  </React.StrictMode>,
)
