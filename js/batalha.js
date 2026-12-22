// Regras da batalha automática. Não desenha nada: só calcula o que acontece
// e devolve uma lista de eventos pra tela animar.

import { atributos, bonusTalentos, registroNovo, habilidadeComEstrelas, poder } from './evolucao.js';

// Gerador de números aleatórios com semente (mesma semente = mesma batalha).
export function criarRng(semente) {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function montarUnidade(base, lado, col, linha, nivel, uid, cfg) {
  const f = 1 + cfg.crescimentoPorNivel * (nivel - 1);
  const vida = Math.round(base.vida * f);
  return {
    uid, id: base.id, nome: base.nome, emoji: base.emoji, projetil: base.projetil, tiro: base.tiro || null,
    habilidade: base.habilidade, chefe: !!base.chefe,
    alcance: base.alcance || 'longe', alvoTipo: base.alvo || 'frente',
    faccao: base.faccao || null, categoria: base.categoria || null, forteContra: null, vantagem: 0,
    lado, col, linha, nivel,
    vidaMax: vida, vida,
    atq: Math.round(base.atq * f), def: Math.round(base.def * f), vel: base.vel,
    seiva: 0, escudo: 0, escudoTurnos: 0, reflete: 0, refleteTurnos: 0,
    sono: 0, lento: 0, lentoTurnos: 0,
    status: {}, // efeitos de status: { veneno: { valor, turnos }, ... }
  };
}

// Bônus de time: quantas plantas de cada facção e quanto cada uma ganha.
export function bonusFaccoes(time, dados) {
  const fx = dados.faccoes;
  const contagem = {};
  for (const m of time) {
    const p = dados.plantas.find((x) => x.id === m.planta);
    if (p && p.faccao) contagem[p.faccao] = (contagem[p.faccao] || 0) + 1;
  }
  return fx.faccoes
    .filter((f) => fx.bonusTime[contagem[f.id]])
    .map((f) => ({ faccao: f, qtd: contagem[f.id], bonus: fx.bonusTime[contagem[f.id]] }));
}

// Quem cada unidade vence: plantas batem forte numa categoria de praga, pragas numa facção.
function marcarVantagem(u, dados) {
  const fx = dados.faccoes;
  if (!fx) return;
  if (u.faccao) {
    u.forteContra = fx.faccoes.find((f) => f.id === u.faccao)?.forteContra || null;
    u.vantagem = fx.vantagemPlanta;
  } else if (u.categoria) {
    u.forteContra = fx.categorias.find((c) => c.id === u.categoria)?.forteContra || null;
    u.vantagem = fx.vantagemPraga;
  }
}

// Monta uma planta pronta pra lutar (atributos, habilidade com estrelas e talentos).
// "lado" é 'planta' (jogador) ou 'praga' (time rival da Arena).
function unidadeDePlanta(base, registro, m, lado, uid, dados, cfg) {
  const u = montarUnidade(base, lado, m.col, m.linha, registro.nivel, uid, cfg);
  u.rank = registro.ascensao || 0;
  u.fusao = registro.fusao || 0;
  const stats = atributos(base, registro, dados);
  Object.assign(u, stats, {
    vidaMax: stats.vida, estrelas: registro.estrelas,
    habilidade: habilidadeComEstrelas(base.habilidade, registro.estrelas),
  });
  // Talentos: crítico, força da habilidade e seiva
  const tal = bonusTalentos(registro, dados, base);
  u.bonusCritico = tal.critico;
  u.bonusCritDano = tal.critDano;
  u.bonusSeivaTurno = tal.seivaTurno;
  u.seiva = Math.min(100, tal.seivaInicial);
  if (tal.potencia > 0) {
    const h = { ...u.habilidade };
    if (h.mult) h.mult = Math.round(h.mult * (1 + tal.potencia) * 100) / 100;
    if (h.seiva) h.seiva = Math.round(h.seiva * (1 + tal.potencia));
    if (h.reflete) h.reflete = Math.round(h.reflete * (1 + tal.potencia) * 100) / 100;
    if (h.pctVida) h.pctVida = Math.round(h.pctVida * (1 + tal.potencia) * 1000) / 1000;
    u.habilidade = h;
  }
  return u;
}

// Monta as unidades dos dois lados a partir do time do jogador e da batalha escolhida.
// "colecao" traz nível, estrelas e equipamentos de cada planta.
export function prepararBatalha(batalha, time, dados, colecao = {}) {
  const cfg = dados.config.batalha;
  const unidades = [];
  let n = 0;
  const lab = batalha.labirinto || null;
  const timeUsado = batalha.time || time;
  for (const m of timeUsado) {
    const base = dados.plantas.find((p) => p.id === m.planta);
    if (!base) continue;
    if (lab && (lab.vidas[m.planta] ?? 1) <= 0) continue; // planta caída no labirinto
    const registro = colecao[m.planta] || registroNovo();
    const u = unidadeDePlanta(base, registro, m, 'planta', `u${n++}`, dados, cfg);
    if (lab) {
      // bênçãos do Labirinto
      const b = lab.mods;
      u.vida = u.vidaMax = Math.max(1, Math.round(u.vidaMax * (1 + b.vida)));
      u.atq = Math.round(u.atq * (1 + b.atq));
      u.def = Math.round(u.def * (1 + b.def));
      u.vel = Math.max(1, u.vel + b.vel);
      u.bonusCritico = (u.bonusCritico || 0) + b.critico;
      u.bonusSeivaTurno = (u.bonusSeivaTurno || 0) + b.seivaTurno;
      u.seiva = Math.max(u.seiva, b.seivaInicial);
    }
    marcarVantagem(u, dados);
    unidades.push(u);
  }
  if (dados.faccoes) {
    for (const { faccao, bonus } of bonusFaccoes(timeUsado, dados)) {
      for (const u of unidades.filter((x) => x.faccao === faccao.id)) {
        u[faccao.atributo] = Math.round(u[faccao.atributo] * (1 + bonus));
        if (faccao.atributo === 'vida') u.vidaMax = u.vida;
      }
    }
  }
  if (lab) {
    // a vida que sobrou de uma sala pra outra (depois do bônus de facção)
    for (const u of unidades) u.vida = Math.max(1, Math.round(u.vidaMax * (lab.vidas[u.id] ?? 1)));
  }
  for (const i of batalha.inimigos) {
    const base = dados.pragas.find((p) => p.id === i.praga);
    if (!base) continue;
    const u = montarUnidade(base, 'praga', i.col, i.linha, i.nivel || batalha.nivel, `u${n++}`, cfg);
    // regras especiais (ex.: Desafio do Dia com pragas mais fortes)
    for (const [atributo, mult] of Object.entries(batalha.multPragas || {})) {
      u[atributo] = Math.round(u[atributo] * mult);
      if (atributo === 'vida') u.vidaMax = u.vida;
    }
    // pragas de nível alto ficam mais fortes aos poucos (não vale no Labirinto, que já se ajusta ao time)
    const pf = cfg.pragaForte;
    if (pf && !lab) {
      const rampa = Math.min(1, Math.max(0, (u.nivel - pf.de) / (pf.ate - pf.de)));
      for (const atributo of ['vida', 'atq', 'def']) {
        if (pf[atributo]) u[atributo] = Math.round(u[atributo] * (1 + (pf[atributo] - 1) * rampa));
      }
      u.vidaMax = u.vida;
    }
    // ajuste só desse inimigo (ex.: chefe da Invasão)
    for (const [atributo, mult] of Object.entries(i.mult || {})) u[atributo] = Math.round(u[atributo] * mult);
    // vida fixa (ex.: chefe da Invasão, que guarda a vida entre uma batalha e outra)
    if (i.vida) {
      u.vida = i.vida;
      u.vidaMax = i.vidaMax || i.vida;
    }
    marcarVantagem(u, dados);
    unidades.push(u);
  }
  if (batalha.rival) {
    // Arena: o outro lado também é um time de plantas (no lado das pragas), com bônus de facção
    const r = batalha.rival;
    const doRival = [];
    for (const m of r.time) {
      const base = dados.plantas.find((p) => p.id === m.planta);
      if (!base) continue;
      doRival.push(unidadeDePlanta(base, r.colecao[m.planta] || registroNovo(), m, 'praga', `u${n++}`, dados, cfg));
    }
    if (dados.faccoes) {
      for (const { faccao, bonus } of bonusFaccoes(r.time, dados)) {
        for (const u of doRival.filter((x) => x.faccao === faccao.id)) {
          u[faccao.atributo] = Math.round(u[faccao.atributo] * (1 + bonus));
          if (faccao.atributo === 'vida') u.vidaMax = u.vida;
        }
      }
    }
    unidades.push(...doRival);
  }
  return unidades;
}

// Poder total de cada lado, já com bônus de facção e regras da batalha.
export function poderLados(batalha, time, dados, colecao = {}) {
  const soma = { planta: 0, praga: 0 };
  for (const u of prepararBatalha(batalha, time, dados, colecao)) soma[u.lado] += poder(u, dados);
  return soma;
}

export function rolarCartas(batalha, rng) {
  return batalha.cartas.filter((c) => rng() < c.chance).map((c) => c.carta);
}

// Roda a batalha inteira. ATENÇÃO: altera as unidades recebidas (passe uma cópia).
export function simular(unidades, cfg, semente) {
  const rng = criarRng(semente);
  const eventos = [];

  const vivos = (lado) => unidades.filter((u) => u.lado === lado && u.vida > 0);
  const inimigos = (u) => vivos(u.lado === 'planta' ? 'praga' : 'planta');
  const aliados = (u) => vivos(u.lado);
  const velEfetiva = (u) => u.vel * (1 - u.lento);
  const reducao = (u, nome) => (u.status[nome] ? u.status[nome].valor : 0);
  const BONS = ['regeneracao'];

  // Aplica o efeito de status da habilidade ("aplica") em quem ela acertou ou ajudou.
  function aplicarStatus(u, h, efeitos) {
    const a = h.aplica;
    if (!a) return;
    const bom = BONS.includes(a.status);
    const tipos = bom ? ['cura', 'escudo'] : ['dano'];
    const alvos = new Set(efeitos.filter((e) => tipos.includes(e.tipo) && !e.reflexo).map((e) => e.alvo));
    for (const uid of alvos) {
      const alvo = unidades.find((x) => x.uid === uid);
      if (!alvo || alvo.vida <= 0 || alvo.lado !== (bom ? u.lado : (u.lado === 'planta' ? 'praga' : 'planta'))) continue;
      // veneno, queimadura e regeneração guardam o valor por rodada; fraqueza e casca guardam a redução
      const porRodada = ['veneno', 'queimadura', 'regeneracao'].includes(a.status);
      const valor = porRodada ? Math.max(1, Math.round(u.atq * a.valor)) : a.valor;
      alvo.status[a.status] = { valor, turnos: a.turnos };
      efeitos.push({ alvo: uid, tipo: 'status', status: a.status });
    }
  }

  // ---------- Relíquias do Labirinto ----------
  // Só valem pro lado das plantas. Cada uma tem teto de disparos por sala ("max"), e nenhuma dispara
  // outra: os efeitos mexem direto nas unidades, sem passar por bater() nem pela cura das habilidades.
  const reliquias = (cfg.reliquias || []).map((r) => ({ ...r, usos: 0 }));
  let acao = 1; // conta cada ataque (e cada fim de rodada)
  const EFEITO_RELIQUIA = {
    energiaPropria: (r, { autor }) => (autor && autor.vida > 0 ? darEnergia([autor], r.valor) : []),
    energiaAliadas: (r, { alvo }) => darEnergia(vivos('planta').filter((u) => u !== alvo), r.valor),
    curaFerida: (r) => curarFracao(vivos('planta').sort((a, b) => a.vida / a.vidaMax - b.vida / b.vidaMax).slice(0, 1), r.valor),
    curaTime: (r) => curarFracao(vivos('planta'), r.valor),
    tiraEnergia(r, { alvo }) {
      const valor = alvo.vida > 0 ? Math.min(r.valor, alvo.seiva) : 0;
      alvo.seiva -= valor;
      return valor > 0 ? [{ alvo: alvo.uid, valor }] : [];
    },
    sobraEscudo(r, { alvo, sobra }) {
      const valor = Math.round(Math.min(sobra, alvo.vidaMax * r.tetoVida));
      if (valor < 1) return [];
      alvo.escudo += valor;
      alvo.escudoTurnos = Math.max(alvo.escudoTurnos, r.turnos);
      return [{ alvo: alvo.uid, valor, escudoDepois: alvo.escudo }];
    },
    sobraEnergia: (r, { alvo, sobra }) => darEnergia([alvo], Math.min(r.valor, Math.round((sobra / alvo.vidaMax) * 100))),
    passaStatus(r, { status }) {
      const nomes = r.passa.filter((n) => status[n]);
      const outras = vivos('praga');
      if (!nomes.length || !outras.length) return [];
      const nova = outras[Math.floor(rng() * outras.length)];
      for (const n of nomes) {
        const antes = nova.status[n] || { valor: 0, turnos: 0 };
        nova.status[n] = { valor: Math.max(antes.valor, status[n].valor), turnos: Math.max(antes.turnos, status[n].turnos) };
      }
      return [{ alvo: nova.uid, passou: nomes }];
    },
    tonteia(r, { status, controlada }) {
      const outras = vivos('praga');
      if (!outras.length || !(controlada || Object.keys(status).some((n) => !BONS.includes(n)))) return [];
      const nova = outras[Math.floor(rng() * outras.length)];
      nova.sono = Math.max(nova.sono, r.turnos);
      return [{ alvo: nova.uid, tonto: true }];
    },
    segura(r, { alvo }) {
      if (alvo.vida > 0) return [];
      alvo.vida = 1;
      alvo.salvaNaAcao = acao;
      return [{ alvo: alvo.uid, vidaDepois: 1 }];
    },
  };

  function darEnergia(quem, valor) {
    return quem.filter((u) => u.seiva < 100 && valor > 0).map((u) => {
      const dado = Math.min(valor, 100 - u.seiva);
      u.seiva += dado;
      return { alvo: u.uid, valor: dado };
    });
  }

  function curarFracao(quem, fracao) {
    return quem.filter((u) => u.vida < u.vidaMax).map((u) => {
      const valor = Math.min(u.vidaMax - u.vida, Math.max(1, Math.round(u.vidaMax * fracao)));
      u.vida += valor;
      return { alvo: u.uid, valor, vidaDepois: u.vida };
    });
  }

  function disparar(gatilho, ctx, efeitos) {
    for (const r of reliquias) {
      if (r.gatilho !== gatilho || r.usos >= r.max) continue;
      if (gatilho === 'quaseCaiu' && r.limite && ctx.alvo.vida / ctx.alvo.vidaMax >= r.limite) continue;
      const feitos = EFEITO_RELIQUIA[r.efeito](r, ctx);
      if (!feitos.length) continue; // não teve efeito: não gasta o disparo
      r.usos += 1;
      for (const f of feitos) efeitos.push({ tipo: 'reliquia', id: r.id, ...f });
    }
  }

  // Uma praga caiu. "autor" = a planta que derrubou (null se foi veneno ou queimadura).
  function pragaCaiu(praga, autor, efeitos, status = praga.status) {
    if (praga.lado !== 'praga' || !reliquias.length) return;
    disparar('aoDerrubar', { alvo: praga, autor }, efeitos);
    disparar('statusAoCair', { alvo: praga, status, controlada: praga.sono > 0 || praga.lento > 0 }, efeitos);
  }

  // Uma planta perdeu vida: pode ser a hora do Espantalho ou do Sino. Os avisos vão pra "depois",
  // porque o dano precisa aparecer antes na tela.
  function plantaFerida(planta) {
    if (planta.vida <= 0 && planta.salvaNaAcao === acao) planta.vida = 1; // o Espantalho segura até o fim do ataque inteiro
    const depois = [];
    if (planta.lado === 'planta' && reliquias.length) disparar('quaseCaiu', { alvo: planta }, depois);
    return depois;
  }

  const acabou = () => !vivos('planta').length || !vivos('praga').length;

  function foto() {
    const snap = {};
    for (const u of unidades) {
      snap[u.uid] = { vida: u.vida, seiva: u.seiva, escudo: u.escudo, sono: u.sono, lento: u.lento, status: Object.keys(u.status) };
    }
    return snap;
  }

  // Alvo padrão, conforme o padrão de ataque da unidade (campo "alvo" nos dados):
  // frente (padrão), fraco (menos vida), forte (mais vida), tras (coluna de trás) ou aleatorio.
  // Quem luta corpo a corpo ("alcance": "perto") só alcança a linha da frente.
  function alvoPadrao(u) {
    const todos = inimigos(u);
    if (!todos.length) return null;
    const tipo = u.alvoTipo || 'frente';
    const frente = todos.filter((i) => i.col === 0);
    let opcoes = todos;
    if (u.alcance === 'perto' || tipo === 'frente') opcoes = frente.length ? frente : todos;
    else if (tipo === 'tras') {
      const tras = todos.filter((i) => i.col === 1);
      opcoes = tras.length ? tras : todos;
    }
    if (tipo === 'fraco') return [...opcoes].sort((a, b) => a.vida / a.vidaMax - b.vida / b.vidaMax)[0];
    if (tipo === 'rapido') return [...opcoes].sort((a, b) => velEfetiva(b) - velEfetiva(a))[0];
    if (tipo === 'forte') return [...opcoes].sort((a, b) => b.vida - a.vida)[0];
    if (tipo === 'aleatorio') return opcoes[Math.floor(rng() * opcoes.length)];
    let menor = Infinity;
    for (const o of opcoes) menor = Math.min(menor, Math.abs(o.linha - u.linha));
    const perto = opcoes.filter((o) => Math.abs(o.linha - u.linha) === menor);
    return perto[Math.floor(rng() * perto.length)];
  }

  function bater(atacante, alvo, mult, efeitos) {
    if (atacante.vida <= 0) return; // morreu no meio do ataque (espinhos)
    const eficaz = !!atacante.forteContra && atacante.forteContra === (alvo.faccao || alvo.categoria);
    const atq = atacante.atq * (1 - reducao(atacante, 'fraqueza'));
    const def = alvo.def * (1 - reducao(alvo, 'casca'));
    // defesa relativa: quanto maior a defesa perto do ataque de quem bate, menos dano passa
    let bruto = atq * mult * cfg.multDano * (atq / (atq + cfg.kDef * def || 1));
    if (eficaz) bruto *= 1 + atacante.vantagem;
    if (atacante.alcance === 'perto') bruto *= cfg.multPerto || 1;
    bruto *= 1 - cfg.variacao + rng() * 2 * cfg.variacao;
    const critico = rng() < cfg.chanceCritico + (atacante.bonusCritico || 0);
    if (critico) bruto *= cfg.multCritico + (atacante.bonusCritDano || 0);
    const dano = Math.max(1, Math.round(bruto));
    const absorvido = Math.min(alvo.escudo, dano);
    alvo.escudo -= absorvido;
    const resto = dano - absorvido;
    alvo.vida = Math.max(0, alvo.vida - resto);
    const socorro = plantaFerida(alvo);
    alvo.seiva = Math.min(100, alvo.seiva + cfg.seivaAoApanhar);
    efeitos.push({ alvo: alvo.uid, tipo: 'dano', valor: dano, critico, eficaz, absorvido, vidaDepois: alvo.vida, morreu: alvo.vida === 0 }, ...socorro);
    if (atacante.lado === 'planta') {
      if (critico) disparar('aoCritico', { alvo, autor: atacante }, efeitos);
      if (alvo.vida === 0) pragaCaiu(alvo, atacante, efeitos);
    }

    if (alvo.reflete > 0 && resto > 0 && atacante.vida > 0) {
      const volta = Math.max(1, Math.round(resto * alvo.reflete));
      atacante.vida = Math.max(0, atacante.vida - volta);
      const socorroVolta = plantaFerida(atacante);
      efeitos.push({ alvo: atacante.uid, tipo: 'dano', valor: volta, critico: false, absorvido: 0, reflexo: true, vidaDepois: atacante.vida, morreu: atacante.vida === 0 }, ...socorroVolta);
      if (atacante.vida === 0) pragaCaiu(atacante, alvo, efeitos);
    }
  }

  function usarHabilidade(u, efeitos) {
    const h = u.habilidade;
    const alvo = alvoPadrao(u);
    switch (h.tipo) {
      case 'area_coluna':
        if (alvo) inimigos(u).filter((i) => i.col === alvo.col).forEach((i) => bater(u, i, h.mult, efeitos));
        break;
      case 'espinhos':
        u.reflete = h.reflete;
        u.refleteTurnos = h.turnos;
        efeitos.push({ alvo: u.uid, tipo: 'espinhos' });
        if (alvo) (h.coluna ? inimigos(u).filter((i) => i.col === alvo.col) : [alvo]).forEach((i) => bater(u, i, h.mult, efeitos));
        break;
      case 'rajada': {
        let ultimo = null;
        for (let i = 0; i < h.golpes; i++) {
          let lista = inimigos(u);
          if (u.alcance === 'perto' && lista.some((i) => i.col === 0)) lista = lista.filter((i) => i.col === 0);
          if (!lista.length) break;
          ultimo = lista[Math.floor(rng() * lista.length)];
          bater(u, ultimo, h.mult, efeitos);
          if (h.perfura) { // Bambu Pipoca: cada golpe atravessa e acerta quem está atrás
            const atras = inimigos(u).find((x) => x.linha === ultimo.linha && x.col === 1 && x !== ultimo);
            if (atras) bater(u, atras, h.mult, efeitos);
          }
        }
        if (h.atordoa && ultimo && ultimo.vida > 0) { // Coco Raizão: o último golpe deixa tonto
          ultimo.sono = Math.max(ultimo.sono, 1);
          efeitos.push({ alvo: ultimo.uid, tipo: 'atordoado' });
        }
        break;
      }
      case 'cura': {
        const feridos = aliados(u).sort((a, b) => a.vida / a.vidaMax - b.vida / b.vidaMax).slice(0, h.alvos || 1);
        const valor = Math.round(u.atq * h.mult);
        for (const ferido of feridos) {
          const sobra = valor - (ferido.vidaMax - ferido.vida);
          ferido.vida = Math.min(ferido.vidaMax, ferido.vida + valor);
          efeitos.push({ alvo: ferido.uid, tipo: 'cura', valor, vidaDepois: ferido.vida });
          if (sobra > 0 && u.lado === 'planta') disparar('curaSobra', { alvo: ferido, sobra }, efeitos);
        }
        break;
      }
      case 'escudo': {
        const valor = Math.round(u.atq * h.mult);
        for (const a of aliados(u)) {
          a.escudo = Math.max(a.escudo, valor);
          a.escudoTurnos = h.turnos;
          efeitos.push({ alvo: a.uid, tipo: 'escudo', valor: a.escudo });
        }
        if (h.seiva) { // Couve Escudeira: reparte um pote de seiva, enchendo primeiro os mais vazios
          let pote = Math.round(h.seiva * (h.pote || 1));
          const fila = aliados(u).filter((a) => a !== u).sort((a, b) => a.seiva - b.seiva);
          for (const a of [...fila, u]) {
            const dado = Math.min(pote, 100 - a.seiva);
            if (dado <= 0) continue;
            a.seiva += dado;
            pote -= dado;
            efeitos.push({ alvo: a.uid, tipo: 'seiva', valor: dado });
            if (pote <= 0) break;
          }
        }
        break;
      }
      case 'perfurar':
        if (alvo) {
          bater(u, alvo, h.mult, efeitos);
          const atras = inimigos(u).find((i) => i.linha === alvo.linha && i.col === 1 && i !== alvo);
          if (atras) bater(u, atras, h.mult, efeitos);
        }
        break;
      case 'sono': {
        // Melancia Sonolenta ("area"): acerta toda a linha da frente
        const frente = inimigos(u).filter((i) => i.col === 0);
        const alvos = !alvo ? [] : h.area ? (frente.length ? frente : inimigos(u)) : [alvo];
        for (const a of alvos) {
          bater(u, a, h.mult, efeitos);
          if (a.vida > 0) { a.sono = h.turnos; efeitos.push({ alvo: a.uid, tipo: 'sono' }); }
        }
        break;
      }
      case 'lentidao':
        if (alvo) {
          bater(u, alvo, h.mult, efeitos);
          if (alvo.vida > 0) {
            alvo.lento = h.reducao;
            alvo.lentoTurnos = h.turnos;
            efeitos.push({ alvo: alvo.uid, tipo: 'lento' });
          }
        }
        break;
      case 'golpe':
        if (alvo) bater(u, alvo, h.mult, efeitos);
        break;
      case 'energia':
        if (alvo) bater(u, alvo, h.mult, efeitos);
        for (const a of aliados(u)) {
          if (a === u) continue;
          a.seiva = Math.min(100, a.seiva + h.seiva);
          efeitos.push({ alvo: a.uid, tipo: 'seiva', valor: h.seiva });
        }
        break;
      case 'protecao': {
        if (alvo) bater(u, alvo, h.mult, efeitos);
        const valor = Math.round(u.vidaMax * h.pctVida);
        const frente = aliados(u).filter((a) => a.col === 0 || a === u);
        for (const a of frente) {
          a.escudo = Math.max(a.escudo, valor);
          a.escudoTurnos = Math.max(a.escudoTurnos, h.turnos);
          efeitos.push({ alvo: a.uid, tipo: 'escudo', valor: a.escudo });
        }
        break;
      }
      case 'devorar': {
        const presa = inimigos(u).sort((a, b) => a.vida / a.vidaMax - b.vida / b.vidaMax)[0];
        if (presa) bater(u, presa, h.mult * (presa.vida / presa.vidaMax < h.limite ? h.bonus : 1), efeitos);
        break;
      }
      default:
        if (alvo) bater(u, alvo, 1, efeitos);
    }
    aplicarStatus(u, h, efeitos);
  }

  function agir(u) {
    acao += 1;
    if (u.sono > 0) {
      u.sono -= 1;
      eventos.push({ tipo: 'acao', de: u.uid, dormindo: true, efeitos: [], snap: foto() });
      return;
    }
    const efeitos = [];
    const especial = u.seiva >= 100;
    if (especial) {
      u.seiva = 0;
      usarHabilidade(u, efeitos);
    } else {
      const alvo = alvoPadrao(u);
      if (alvo) bater(u, alvo, 1, efeitos);
      u.seiva = Math.min(100, u.seiva + cfg.seivaPorTurno + (u.bonusSeivaTurno || 0));
    }
    eventos.push({
      tipo: 'acao', de: u.uid, especial, perto: u.alcance === 'perto',
      nomeHab: especial ? u.habilidade.nome : null,
      habTipo: especial ? u.habilidade.tipo : null,
      habDe: especial ? u.id : null,
      efeitos, snap: foto(),
    });
  }

  // Fim da rodada: veneno e queimadura tiram vida, regeneração cura, e os efeitos perdem 1 rodada.
  function tickStatus() {
    if (acabou()) return;
    acao += 1;
    const efeitos = [];
    const quedas = []; // pragas que caíram por veneno ou queimadura nesta rodada
    for (const u of unidades) {
      if (u.vida <= 0) continue;
      for (const nome of ['veneno', 'queimadura']) {
        const st = u.status[nome];
        if (!st || u.vida <= 0) continue;
        const dano = Math.min(u.vida, st.valor);
        u.vida -= dano;
        const socorro = plantaFerida(u);
        if (u.vida === 0) {
          // o que pula leva as rodadas que ainda faltavam (pelo menos 1)
          const status = structuredClone(u.status);
          for (const st of Object.values(status)) st.turnos = Math.max(1, st.turnos - 1);
          quedas.push({ u, status });
        }
        efeitos.push({ alvo: u.uid, tipo: 'dano', valor: dano, critico: false, absorvido: 0, [nome]: true, porStatus: nome, vidaDepois: u.vida, morreu: u.vida === 0 }, ...socorro);
      }
      const rg = u.status.regeneracao;
      if (rg && u.vida > 0) {
        const valor = Math.min(rg.valor, u.vidaMax - u.vida);
        u.vida += valor;
        if (valor > 0) efeitos.push({ alvo: u.uid, tipo: 'cura', valor, porStatus: 'regeneracao', vidaDepois: u.vida });
      }
    }
    for (const u of unidades) {
      for (const nome of Object.keys(u.status)) if (--u.status[nome].turnos <= 0) delete u.status[nome];
    }
    // depois da conta das rodadas, pro efeito que pulou só agir a partir da próxima
    for (const q of quedas) pragaCaiu(q.u, null, efeitos, q.status);
    if (efeitos.length) eventos.push({ tipo: 'status', efeitos, snap: foto() });
  }

  function passarTurno() {
    tickStatus();
    for (const u of unidades) {
      if (u.escudoTurnos > 0 && --u.escudoTurnos === 0) u.escudo = 0;
      if (u.refleteTurnos > 0 && --u.refleteTurnos === 0) u.reflete = 0;
      if (u.lentoTurnos > 0 && --u.lentoTurnos === 0) u.lento = 0;
    }
  }

  let rodada = 0;
  while (!acabou() && rodada < cfg.maxRodadas) {
    rodada += 1;
    eventos.push({ tipo: 'rodada', n: rodada });
    const ordem = unidades
      .filter((u) => u.vida > 0)
      .map((u) => ({ u, r: velEfetiva(u) + rng() }))
      .sort((a, b) => b.r - a.r)
      .map((o) => o.u);
    for (const u of ordem) {
      if (acabou()) break;
      if (u.vida > 0) agir(u);
    }
    passarTurno();
  }

  const vitoria = vivos('praga').length === 0 && vivos('planta').length > 0;
  const plantasVivas = vivos('planta').length;
  const plantasTotal = unidades.filter((u) => u.lado === 'planta').length;
  eventos.push({ tipo: 'fim', vitoria, rodadas: rodada, snap: foto() });
  return { vitoria, rodadas: rodada, eventos, plantasVivas, plantasTotal };
}
