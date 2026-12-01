// ============================================
// 💰 MÓDULO DE ANÁLISE DE CUSTOS
// ============================================

let precosKits = {};
let precosGeradores = {};
let graficoCustosInstance = null;
let ultimoResultadoCustosKits = { porKit: {}, porMes: {}, total: 0 };
let ultimoResultadoCustosGeradores = {
    detalhes: [],
    porMes: {},
    total: 0,
    totalSemTransporte: 0,
    totalParaMci: 0
};
const STORAGE_PRECOS_KITS = 'radiocalc_precos_kits';
const STORAGE_PRECOS_GERADORES = 'radiocalc_precos_geradores';
const STORAGE_HISTORICO_PRECOS = 'radiocalc_historico_alteracoes_precos';
const STORAGE_INCLUIR_TRANSPORTE_MCI = 'radiocalc_incluir_transporte_mci';
let historicoAlteracoesPrecos = [];
let incluirTransporteNoMci = carregarPreferenciaTransporteMciLocal();

const KITS_CUSTOS = ['MIBI', 'MDP', 'DMSA', 'DTPA', 'FITATO', 'PIRO', 'TRODAT'];
const ATIVIDADES_GERADORES = [2000, 1500, 1250, 1000, 750, 500, 250];
const PRECOS_PADRAO_CUSTOS = {
    MIBI: 250,
    MDP: 180,
    DMSA: 200,
    DTPA: 190,
    FITATO: 170,
    PIRO: 160,
    TRODAT: 850,
    precoPorAtividade: 3500
};

function carregarPreferenciaTransporteMciLocal() {
    try {
        return localStorage.getItem(STORAGE_INCLUIR_TRANSPORTE_MCI) === 'true';
    } catch (erro) {
        console.error('❌ Erro ao carregar a preferência de transporte por mCi:', erro);
        return false;
    }
}

function salvarPreferenciaTransporteMciLocal() {
    try {
        localStorage.setItem(STORAGE_INCLUIR_TRANSPORTE_MCI, String(incluirTransporteNoMci));
        return true;
    } catch (erro) {
        console.error('❌ Erro ao salvar a preferência de transporte por mCi:', erro);
        return false;
    }
}

function atualizarBotaoTransporteMci() {
    const botao = document.getElementById('toggleTransporteNoMci');
    if (!botao) return;

    botao.textContent = `🚚 Transporte no R$/mCi: ${incluirTransporteNoMci ? 'SIM' : 'NÃO'}`;
    botao.setAttribute('aria-pressed', String(incluirTransporteNoMci));
    botao.style.borderColor = incluirTransporteNoMci ? 'rgba(46,204,113,0.7)' : 'rgba(255,255,255,0.2)';
    botao.style.background = incluirTransporteNoMci ? 'rgba(46,204,113,0.18)' : 'rgba(255,255,255,0.05)';
    botao.style.color = incluirTransporteNoMci ? '#2ecc71' : '#b9c9bd';
}

async function alternarTransporteNoMci() {
    incluirTransporteNoMci = !incluirTransporteNoMci;
    atualizarBotaoTransporteMci();
    const salvoLocalmente = salvarPreferenciaTransporteMciLocal();
    const botao = document.getElementById('toggleTransporteNoMci');
    if (botao) botao.disabled = true;

    const [, salvoNaNuvem] = await Promise.all([
        atualizarDashboardUnificado(),
        salvarPrecosCustosNuvem()
    ]);

    if (botao) botao.disabled = false;
    if (!salvoLocalmente || !salvoNaNuvem) {
        mostrarToastCustos('⚠️ Preferência aplicada, mas não foi possível salvar em todos os locais.');
    }
}

// ============================================
// 💾 PERSISTÊNCIA DOS PREÇOS
// ============================================

function carregarPrecosKits() {
    try {
        const dados = localStorage.getItem(STORAGE_PRECOS_KITS);
        precosKits = dados ? JSON.parse(dados) : {};
        if (!precosKits || typeof precosKits !== 'object' || Array.isArray(precosKits)) {
            precosKits = {};
        }
    } catch (erro) {
        console.error('❌ Erro ao carregar preços dos kits:', erro);
        precosKits = {};
    }

    return precosKits;
}

function carregarPrecosGeradores() {
    try {
        const dados = localStorage.getItem(STORAGE_PRECOS_GERADORES);
        precosGeradores = dados ? JSON.parse(dados) : {};
        if (!precosGeradores || typeof precosGeradores !== 'object' || Array.isArray(precosGeradores)) {
            precosGeradores = {};
        }
        let precisaSalvar = false;
        const precoLegado = precosGeradores.precoPorAtividade ?? precosGeradores.precoPadrao;
        if (precoLegado !== undefined) {
            ATIVIDADES_GERADORES.forEach(atividade => {
                if (precosGeradores[atividade] === undefined) {
                    precosGeradores[atividade] = precoLegado;
                }
            });
            delete precosGeradores.precoPorAtividade;
            delete precosGeradores.precoPadrao;
            precisaSalvar = true;
        }
        const precoTransporte = obterValorPreco(precosGeradores.transporte);
        if (precosGeradores.transporte !== precoTransporte) {
            precosGeradores.transporte = precoTransporte;
            precisaSalvar = true;
        }
        if (precisaSalvar) {
            salvarPrecosGeradoresStorage();
        }
    } catch (erro) {
        console.error('❌ Erro ao carregar preços dos geradores:', erro);
        precosGeradores = {};
    }

    return precosGeradores;
}

function salvarPrecosKitsStorage() {
    try {
        localStorage.setItem(STORAGE_PRECOS_KITS, JSON.stringify(precosKits));
        return true;
    } catch (erro) {
        console.error('❌ Erro ao salvar preços dos kits:', erro);
        return false;
    }
}

function salvarPrecosGeradoresStorage() {
    try {
        localStorage.setItem(STORAGE_PRECOS_GERADORES, JSON.stringify(precosGeradores));
        return true;
    } catch (erro) {
        console.error('❌ Erro ao salvar preços dos geradores:', erro);
        return false;
    }
}

async function obterContextoNuvemCustos() {
    try {
        if (typeof firebase === 'undefined' || !firebase.firestore) return null;
        if (typeof verificarUsuarioLogado !== 'function') return null;

        const usuario = await verificarUsuarioLogado();
        if (!usuario?.organizacao || usuario.role !== 'admin') return null;

        if (typeof inicializarFirestore === 'function' && typeof dbEstoque !== 'undefined' && !dbEstoque) {
            await inicializarFirestore();
        }
        if (typeof dbEstoque === 'undefined' || !dbEstoque) return null;

        return { db: dbEstoque, usuario };
    } catch (erro) {
        console.error('❌ Erro ao obter contexto do Firestore para custos:', erro);
        return null;
    }
}

async function carregarPrecosCustosNuvem() {
    try {
        const contexto = await obterContextoNuvemCustos();
        if (!contexto) return false;

        const configuracaoRef = contexto.db
            .collection('organizacoes')
            .doc(contexto.usuario.organizacao)
            .collection('configuracoes')
            .doc('custos');
        const configuracao = await configuracaoRef.get();

        if (configuracao.exists) {
            const dados = configuracao.data();
            if (dados.precosKits && typeof dados.precosKits === 'object') precosKits = dados.precosKits;
            if (dados.precosGeradores && typeof dados.precosGeradores === 'object') {
                precosGeradores = {
                    ...dados.precosGeradores,
                    transporte: obterValorPreco(dados.precosGeradores.transporte)
                };
            }
            if (typeof dados.incluirTransporteNoMci === 'boolean') {
                incluirTransporteNoMci = dados.incluirTransporteNoMci;
                salvarPreferenciaTransporteMciLocal();
            }
            salvarPrecosKitsStorage();
            salvarPrecosGeradoresStorage();
        }

        const historicoSnapshot = await configuracaoRef.collection('historicoPrecos').get();
        historicoAlteracoesPrecos = historicoSnapshot.docs
            .map(documento => ({ id: documento.id, ...documento.data() }))
            .sort((alteracaoA, alteracaoB) => new Date(alteracaoB.dataHora) - new Date(alteracaoA.dataHora));
        localStorage.setItem(STORAGE_HISTORICO_PRECOS, JSON.stringify(historicoAlteracoesPrecos));
        renderizarListaPrecosKits();
        renderizarListaPrecosGeradores();
        renderizarPrecoTransporteGerador();
        renderizarHistoricoAlteracoes();
        atualizarBotaoTransporteMci();
        console.log('☁️ Preços de custos carregados da organização.');
        return true;
    } catch (erro) {
        console.error('❌ Erro ao carregar preços de custos da nuvem:', erro);
        return false;
    }
}

async function salvarPrecosCustosNuvem(alteracoes = []) {
    try {
        const contexto = await obterContextoNuvemCustos();
        if (!contexto) return false;

        const configuracaoRef = contexto.db
            .collection('organizacoes')
            .doc(contexto.usuario.organizacao)
            .collection('configuracoes')
            .doc('custos');
        await configuracaoRef.set({
            precosKits,
            precosGeradores,
            incluirTransporteNoMci,
            atualizadoEm: firebase.firestore.FieldValue.serverTimestamp(),
            atualizadoPor: contexto.usuario.email
        }, { merge: true });

        for (const alteracao of alteracoes) {
            await configuracaoRef.collection('historicoPrecos').add({
                ...alteracao,
                organizacao: contexto.usuario.organizacao,
                sincronizadoEm: firebase.firestore.FieldValue.serverTimestamp()
            });
        }

        console.log('☁️ Preços de custos salvos na organização.');
        return true;
    } catch (erro) {
        console.error('❌ Erro ao salvar preços de custos na nuvem:', erro);
        return false;
    }
}

async function importarPrecosCustosNuvem() {
    const carregado = await carregarPrecosCustosNuvem();
    mostrarToastCustos(carregado
        ? '✅ Preços importados da nuvem da organização!'
        : '⚠️ Não foi possível importar os preços da nuvem.');
}

async function salvarPrecosCustosNuvemManual() {
    const inputTransporte = document.getElementById('precoTransporteGerador');
    precosGeradores = {
        ...precosGeradores,
        transporte: obterValorPreco(inputTransporte?.value ?? precosGeradores.transporte)
    };
    salvarPrecosGeradoresStorage();
    renderizarPrecoTransporteGerador();

    const salvo = await salvarPrecosCustosNuvem();
    mostrarToastCustos(salvo
        ? '✅ Preços salvos na nuvem da organização!'
        : '⚠️ Não foi possível salvar os preços na nuvem.');
}

// ============================================
// 📊 CÁLCULO E FORMATAÇÃO DE CUSTOS
// ============================================

function formatarMoeda(valor) {
    return new Intl.NumberFormat('pt-BR', {
        style: 'currency',
        currency: 'BRL'
    }).format(Number(valor) || 0);
}

function obterDataTimestamp(valor) {
    if (!valor) return null;
    if (typeof valor.toDate === 'function') return valor.toDate();
    if (typeof valor === 'number') return new Date(valor);
    return new Date(valor);
}

function obterDataGeradorCustos(valor) {
    const criarDataLocal = (ano, mes, dia) => {
        const data = new Date(ano, mes - 1, dia);
        return data.getFullYear() === ano && data.getMonth() === mes - 1 && data.getDate() === dia
            ? data
            : null;
    };

    if (typeof valor === 'string') {
        const texto = valor.trim();
        const dataIso = texto.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/);
        if (dataIso) {
            return criarDataLocal(Number(dataIso[1]), Number(dataIso[2]), Number(dataIso[3]));
        }

        const dataBrasileira = texto.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
        if (dataBrasileira) {
            return criarDataLocal(Number(dataBrasileira[3]), Number(dataBrasileira[2]), Number(dataBrasileira[1]));
        }
    }

    if (valor && typeof valor === 'object' && !('toDate' in valor)) {
        const segundos = valor.seconds ?? valor._seconds;
        if (Number.isFinite(Number(segundos))) {
            const dataTimestamp = new Date(Number(segundos) * 1000);
            return criarDataLocal(
                dataTimestamp.getFullYear(),
                dataTimestamp.getMonth() + 1,
                dataTimestamp.getDate()
            );
        }
    }

    const data = obterDataTimestamp(valor);
    if (!data || Number.isNaN(data.getTime())) return null;
    return criarDataLocal(data.getFullYear(), data.getMonth() + 1, data.getDate());
}

function converterNumeroCusto(valor) {
    if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0;
    if (typeof valor !== 'string') return 0;

    let normalizado = valor.trim().replace(/[^\d,.-]/g, '');
    if (!normalizado) return 0;

    const ultimaVirgula = normalizado.lastIndexOf(',');
    const ultimoPonto = normalizado.lastIndexOf('.');
    if (ultimaVirgula !== -1 && ultimoPonto !== -1) {
        normalizado = ultimaVirgula > ultimoPonto
            ? normalizado.replace(/\./g, '').replace(',', '.')
            : normalizado.replace(/,/g, '');
    } else if (ultimaVirgula !== -1) {
        normalizado = normalizado.replace(',', '.');
    }

    const numero = Number(normalizado);
    return Number.isFinite(numero) ? numero : 0;
}

function obterMesCusto(data) {
    const ano = data.getFullYear();
    const mes = String(data.getMonth() + 1).padStart(2, '0');
    return `${ano}-${mes}`;
}

function escaparHtmlCusto(valor) {
    return String(valor ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
}

function calcularCustoPorMci(dtIni, dtFim, totalGeradores = 0, totalParaMci = totalGeradores) {
    const doses = Array.isArray(dosesAdministradas) && dosesAdministradas.length
        ? dosesAdministradas
        : JSON.parse(localStorage.getItem('radiocalc_doses_administradas') || '[]');

    const dosesPeriodo = (Array.isArray(doses) ? doses : []).filter(dose => {
        if (!dose || !dose.data || !dose.atividade) return false;
        const timestamp = new Date(`${dose.data}T00:00:00`).getTime();
        return !Number.isNaN(timestamp) && timestamp >= dtIni && timestamp <= dtFim;
    });

    const atividadeTotal = dosesPeriodo.reduce((soma, dose) => soma + (Number(dose.atividade) || 0), 0);
    const totalDoses = dosesPeriodo.length;
    const custoTotalGeradores = Number(totalGeradores) || 0;
    const custoTotalParaMci = Number(totalParaMci) || 0;
    const custoPorMci = atividadeTotal > 0 ? custoTotalParaMci / atividadeTotal : 0;
    const custoPorPaciente = totalDoses > 0 ? custoTotalGeradores / totalDoses : 0;

    return {
        atividadeTotal,
        totalDoses,
        custoPorMci,
        custoPorPaciente,
        custoTotalGeradores,
        totalParaMci: custoTotalParaMci
    };
}

function renderizarCustoPorMci(indicadores) {
    const custoPorMciEl = document.getElementById('custoPorMci');

    if (custoPorMciEl) {
        const valor = Number(indicadores?.custoPorMci) || 0;
        custoPorMciEl.textContent = formatarMoeda(valor);
        if (valor === 0) {
            custoPorMciEl.style.color = '#888';
        } else if (valor <= 25) {
            custoPorMciEl.style.color = '#2ecc71';
        } else if (valor <= 50) {
            custoPorMciEl.style.color = '#ffd700';
        } else {
            custoPorMciEl.style.color = '#ff6b6b';
        }
    }
}

function calcularCustosPeriodo() {
    return atualizarDashboardUnificado();
}

function calcularCustosKits(dtIni, dtFim) {
    const porKit = {};
    const porMes = {};
    let total = 0;
    const historicoEstoque = typeof historicoMovimentacoes !== 'undefined'
        ? historicoMovimentacoes
        : [];

    historicoEstoque.forEach(evento => {
        const tipoMovimento = String(evento?.tipoMovimento || '')
            .trim()
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '');
        if (tipoMovimento !== 'saida' && tipoMovimento !== 'consumo') return;

        const dataEvento = obterDataTimestamp(evento?.timestamp || evento?.dataHora);
        const timestamp = dataEvento?.getTime();
        if (!dataEvento || Number.isNaN(timestamp) || timestamp < dtIni || timestamp > dtFim) return;

        const kitOriginal = String(evento?.tipoKit || '').trim();
        const chaveKit = normalizarChaveRadiofarmaco(kitOriginal);
        const kit = resolverCodigoKitRadiofarmaco(kitOriginal, precosKits)
            || (chaveKit === 'SESTAMIBI' ? 'MIBI' : chaveKit)
            || 'Não informado';
        const precoHistorico = Number.parseFloat(evento?.precoUnitarioAplicado);
        const precoUnit = Number.isFinite(precoHistorico) && precoHistorico > 0
            ? precoHistorico
            : obterPrecoKitRadiofarmaco(kit, precosKits);
        const quantidade = Number.parseInt(evento?.quantidade, 10) || 0;
        if (precoUnit <= 0 || quantidade <= 0) return;

        const subtotal = precoUnit * quantidade;
        if (!porKit[kit]) {
            porKit[kit] = { quantidade: 0, subtotal: 0, precoUnit };
        }
        porKit[kit].quantidade += quantidade;
        porKit[kit].subtotal += subtotal;
        total += subtotal;

        const mes = obterMesCusto(dataEvento);
        porMes[mes] = (porMes[mes] || 0) + subtotal;
    });

    return { porKit, porMes, total };
}

async function calcularCustosGeradores(dtIni, dtFim) {
    if (typeof carregarTodosGeradoresDaNuvem !== 'function') {
        throw new Error('O carregador completo de geradores da nuvem não está disponível.');
    }
    const registros = await carregarTodosGeradoresDaNuvem(true);
    if (!Array.isArray(registros)) {
        throw new Error('Não foi possível carregar os geradores da organização na nuvem.');
    }
    console.log(`💰 Calculando custos com ${registros.length} registros consolidados da nuvem.`);

    const detalhes = [];
    const porMes = {};
    let total = 0;
    let totalSemTransporte = 0;
    let totalParaMci = 0;

    registros.forEach(registro => {
        console.log("Processando gerador:", registro);
        if (!registro || typeof registro !== 'object') {
            console.warn('⚠️ Registro de gerador inválido; não foi possível calcular a data.');
            return;
        }

        const dataRecebimento = obterDataGeradorCustos(registro.dataRecebimento);
        const timestamp = dataRecebimento?.getTime();
        if (!dataRecebimento || Number.isNaN(timestamp)) {
            console.warn('⚠️ Gerador ignorado: data de recebimento inválida.', registro);
            return;
        }
        if (timestamp < dtIni || timestamp > dtFim) {
            console.log('Gerador fora do período selecionado:', registro, dataRecebimento);
            return;
        }

        const atividade = converterNumeroCusto(registro.atividade);
        const precoAplicado = converterNumeroCusto(registro.precoAplicado);
        const precoConfigurado = converterNumeroCusto(precosGeradores[atividade]);
        const preco = precoAplicado > 0 ? precoAplicado : precoConfigurado;
        const custoTransporte = Math.max(0, converterNumeroCusto(registro.custoTransporte));
        const custoTotal = preco + custoTransporte;
        if (atividade <= 0) {
            console.warn('⚠️ Gerador incluído sem atividade válida; contribuição de custo igual a zero.', registro);
        }
        if (preco <= 0) {
            console.warn('⚠️ Gerador incluído sem preço válido; contribuição de custo igual a zero.', registro);
        }

        detalhes.push({
            lote: registro.lote || 'Não informado',
            dataRecebimento: registro.dataRecebimento,
            atividade,
            preco,
            custoTransporte,
            custoTotal
        });
        total += custoTotal;
        totalSemTransporte += preco;
        totalParaMci += incluirTransporteNoMci ? custoTotal : preco;

        const mes = obterMesCusto(dataRecebimento);
        porMes[mes] = (porMes[mes] || 0) + custoTotal;
    });

    console.log(`💰 Custos de geradores no período: ${detalhes.length} registros, total ${formatarMoeda(total)}.`);
    return { detalhes, porMes, total, totalSemTransporte, totalParaMci };
}

function renderizarCustosKits(resultado) {
    const totalKitsEl = document.getElementById('custoTotalKits');
    if (totalKitsEl) totalKitsEl.textContent = formatarMoeda(resultado.total);

    const corpo = document.getElementById('corpoCustosKits');
    if (!corpo) return;

    const itens = Object.entries(resultado.porKit)
        .sort(([, itemA], [, itemB]) => itemB.subtotal - itemA.subtotal);

    if (itens.length === 0) {
        corpo.innerHTML = '<tr><td colspan="5" style="padding: 25px; text-align: center; color: #718579;">📭 Nenhum dado no período</td></tr>';
        return;
    }

    corpo.innerHTML = itens.map(([kit, item]) => {
        const percentual = resultado.total > 0 ? (item.subtotal / resultado.total) * 100 : 0;
        const nomeKit = typeof getNomeKit === 'function' ? getNomeKit(kit) : kit;
        return `<tr style="border-top: 1px solid rgba(255,255,255,0.06);">
            <td style="padding: 10px; color: #fff;">${escaparHtmlCusto(nomeKit)}</td>
            <td style="padding: 10px; text-align: right; color: #b9c9bd;">${formatarMoeda(item.precoUnit)}</td>
            <td style="padding: 10px; text-align: right; color: #b9c9bd;">${item.quantidade}</td>
            <td style="padding: 10px; text-align: right; color: #b9c9bd;">${formatarMoeda(item.subtotal)}</td>
            <td style="padding: 10px; text-align: right; color: #b9c9bd;">${percentual.toFixed(1)}%</td>
        </tr>`;
    }).join('') + `<tr style="border-top: 2px solid #2ecc71;">
        <td colspan="3" style="padding: 12px; color: #2ecc71; font-weight: 700;">TOTAL</td>
        <td style="padding: 12px; text-align: right; color: #2ecc71; font-weight: 700;">${formatarMoeda(resultado.total)}</td>
        <td style="padding: 12px; text-align: right; color: #2ecc71; font-weight: 700;">100,0%</td>
    </tr>`;
}

function renderizarCustosGeradores(resultado) {
    const corpo = document.getElementById('corpoCustosGeradores');
    if (!corpo) return;

    if (resultado.detalhes.length === 0) {
        corpo.innerHTML = '<tr><td colspan="6" style="padding: 25px; text-align: center; color: #718579;">📭 Nenhum dado no período</td></tr>';
        return;
    }

    corpo.innerHTML = resultado.detalhes.map(item => `<tr style="border-top: 1px solid rgba(255,255,255,0.06);">
        <td style="padding: 10px; color: #fff;">${escaparHtmlCusto(item.lote)}</td>
        <td style="padding: 10px; color: #b9c9bd;">${escaparHtmlCusto(item.dataRecebimento)}</td>
        <td style="padding: 10px; text-align: right; color: #b9c9bd;">${escaparHtmlCusto(item.atividade)}</td>
        <td style="padding: 10px; text-align: right; color: #b9c9bd;">${formatarMoeda(item.preco)}</td>
        <td style="padding: 10px; text-align: right; color: #b9c9bd;">${formatarMoeda(item.custoTransporte)}</td>
        <td style="padding: 10px; text-align: right; color: #b9c9bd;">${formatarMoeda(item.custoTotal)}</td>
    </tr>`).join('') + `<tr style="border-top: 2px solid #00d2ff;">
        <td colspan="5" style="padding: 12px; color: #00d2ff; font-weight: 700;">TOTAL</td>
        <td style="padding: 12px; text-align: right; color: #00d2ff; font-weight: 700;">${formatarMoeda(resultado.total)}</td>
    </tr>`;
}

// ============================================
// 💵 CADASTRO DE PREÇOS E HISTÓRICO
// ============================================

function obterValorPreco(valor) {
    const numero = Number(valor);
    return Number.isFinite(numero) && numero > 0 ? numero : 0;
}

function renderizarListaPrecosKits() {
    const lista = document.getElementById('listaPrecosKitsEdit');
    if (!lista) return;

    lista.innerHTML = KITS_CUSTOS.map(kit => {
        const valor = precosKits[kit] || '';
        return `<label style="color: #b9c9bd; font-size: 0.85rem;">
            ${escaparHtmlCusto(kit)} - preço unitário por frasco (R$)
            <input type="number" id="precoKit_${escaparHtmlCusto(kit)}" data-kit="${escaparHtmlCusto(kit)}" value="${valor}" placeholder="0.00" min="0" step="0.01" style="display: block; width: 100%; box-sizing: border-box; margin-top: 6px; padding: 10px; border: 1px solid #40554a; border-radius: 7px; background: #202d26; color: #fff;">
        </label>`;
    }).join('');
}

function renderizarListaPrecosGeradores() {
    const lista = document.getElementById('listaPrecosGeradoresEdit');
    if (!lista) return;

    lista.innerHTML = ATIVIDADES_GERADORES.map(atividade => `
        <label style="color: #b9c9bd; font-size: 0.85rem;">
            ${atividade} mCi (R$)
            <input type="number" id="precoGerador_${atividade}" data-atividade="${atividade}" value="${precosGeradores[atividade] || ''}" placeholder="0,00" min="0" step="0.01" style="display: block; width: 100%; box-sizing: border-box; margin-top: 6px; padding: 10px; border: 1px solid #40554a; border-radius: 7px; background: #202d26; color: #fff;">
        </label>`).join('');
}

function renderizarPrecoTransporteGerador(valor = precosGeradores.transporte ?? '') {
    const input = document.getElementById('precoTransporteGerador');
    if (input) input.value = valor;
}

function obterUsuarioAtual() {
    try {
        if (typeof firebase !== 'undefined' && firebase.auth) {
            const usuario = firebase.auth().currentUser;
            return usuario?.displayName || usuario?.email || 'Sistema';
        }
    } catch (erro) {
        console.error('❌ Erro ao obter usuário atual:', erro);
    }
    return 'Sistema';
}

function registrarAlteracaoPreco(item, valorAntigo, valorNovo) {
    const antigo = obterValorPreco(valorAntigo);
    const novo = obterValorPreco(valorNovo);
    if (antigo === novo) return;

    historicoAlteracoesPrecos.push({
        dataHora: new Date().toISOString(),
        usuario: obterUsuarioAtual(),
        item,
        valorAnterior: antigo,
        valorNovo: novo
    });

    try {
        localStorage.setItem(STORAGE_HISTORICO_PRECOS, JSON.stringify(historicoAlteracoesPrecos));
    } catch (erro) {
        console.error('❌ Erro ao salvar histórico de preços:', erro);
    }
}

function renderizarHistoricoAlteracoes() {
    const corpo = document.getElementById('corpoHistoricoCustos');
    if (!corpo) return;

    const historicoOrdenado = [...historicoAlteracoesPrecos].sort(
        (alteracaoA, alteracaoB) => new Date(alteracaoB.dataHora) - new Date(alteracaoA.dataHora)
    );

    if (historicoOrdenado.length === 0) {
        corpo.innerHTML = '<tr><td colspan="6" style="padding: 30px; text-align: center; color: #718579;">Nenhuma alteração registrada</td></tr>';
        return;
    }

    corpo.innerHTML = historicoOrdenado.map(alteracao => {
        const anterior = obterValorPreco(alteracao.valorAnterior);
        const novo = obterValorPreco(alteracao.valorNovo);
        const variacao = anterior > 0 ? ((novo - anterior) / anterior) * 100 : null;
        const dataHora = new Date(alteracao.dataHora).toLocaleString('pt-BR');
        const variacaoTexto = variacao === null ? 'N/A' : `${variacao >= 0 ? '+' : ''}${variacao.toFixed(1)}%`;
        const corVariacao = variacao !== null && variacao < 0 ? '#2ecc71' : '#ffb347';

        return `<tr style="border-top: 1px solid rgba(255,255,255,0.06);">
            <td style="padding: 10px; color: #b9c9bd;">${escaparHtmlCusto(dataHora)}</td>
            <td style="padding: 10px; color: #b9c9bd;">${escaparHtmlCusto(alteracao.usuario || 'Sistema')}</td>
            <td style="padding: 10px; color: #fff;">${escaparHtmlCusto(alteracao.item)}</td>
            <td style="padding: 10px; text-align: right; color: #b9c9bd;">${formatarMoeda(anterior)}</td>
            <td style="padding: 10px; text-align: right; color: #b9c9bd;">${formatarMoeda(novo)}</td>
            <td style="padding: 10px; text-align: right; color: ${corVariacao};">${variacaoTexto}</td>
        </tr>`;
    }).join('');
}

function mostrarToastCustos(mensagem) {
    if (typeof mostrarToast === 'function') {
        mostrarToast(mensagem, 'sucesso');
    } else {
        alert(mensagem);
    }
}

async function salvarTodosPrecos() {
    try {
        const quantidadeHistoricoAntes = historicoAlteracoesPrecos.length;
        const kitsAnteriores = { ...precosKits };
        const geradoresAnteriores = { ...precosGeradores };
        const novosPrecosKits = {};
        const inputTransporte = document.getElementById('precoTransporteGerador');
        const novoPrecoTransporte = inputTransporte
            ? obterValorPreco(inputTransporte.value)
            : obterValorPreco(geradoresAnteriores.transporte);

        KITS_CUSTOS.forEach(kit => {
            const input = document.getElementById(`precoKit_${kit}`);
            const novoValor = obterValorPreco(input?.value);
            novosPrecosKits[kit] = novoValor;
            registrarAlteracaoPreco(`Kit ${kit}`, kitsAnteriores[kit], novoValor);
        });

        const novosPrecosGeradores = {};
        ATIVIDADES_GERADORES.forEach(atividade => {
            const input = document.getElementById(`precoGerador_${atividade}`);
            const novoValor = obterValorPreco(input?.value);
            novosPrecosGeradores[atividade] = novoValor;
            registrarAlteracaoPreco(
                `Gerador - atividade ${atividade} mCi`,
                geradoresAnteriores[atividade],
                novoValor
            );
        });
        registrarAlteracaoPreco(
            'Transporte Gerador Tc-99m',
            geradoresAnteriores.transporte,
            novoPrecoTransporte
        );
        novosPrecosGeradores.transporte = novoPrecoTransporte;

        precosKits = novosPrecosKits;
        precosGeradores = novosPrecosGeradores;
        salvarPrecosKitsStorage();
        salvarPrecosGeradoresStorage();
        renderizarPrecoTransporteGerador();
        const novasAlteracoes = historicoAlteracoesPrecos.slice(quantidadeHistoricoAntes);
        const salvoNaNuvem = await salvarPrecosCustosNuvem(novasAlteracoes);
        renderizarHistoricoAlteracoes();
        mostrarToastCustos(salvoNaNuvem
            ? '✅ Preços salvos localmente e na nuvem da organização!'
            : '✅ Preços salvos localmente. Nuvem indisponível no momento.');

        if (typeof calcularCustosPeriodo === 'function') calcularCustosPeriodo();
    } catch (erro) {
        console.error('❌ Erro ao salvar preços:', erro);
        alert('⚠️ Não foi possível salvar os preços.');
    }
}

function restaurarPrecosPadrao() {
    if (!confirm('Deseja restaurar os preços padrão?')) return;

    precosKits = {};
    precosGeradores = {};
    KITS_CUSTOS.forEach(kit => {
        precosKits[kit] = PRECOS_PADRAO_CUSTOS[kit];
    });
    ATIVIDADES_GERADORES.forEach(atividade => {
        precosGeradores[atividade] = PRECOS_PADRAO_CUSTOS.precoPorAtividade;
    });
    precosGeradores.transporte = 0;
    renderizarListaPrecosKits();
    renderizarListaPrecosGeradores();
    renderizarPrecoTransporteGerador(0);
}

async function aplicarTransporteRetroativo() {
    const inputTransporte = document.getElementById('precoTransporteGerador');
    const valorTransporte = Math.max(0, Number(inputTransporte?.value) || 0);
    if (typeof carregarGeradoresSalvos === 'function') carregarGeradoresSalvos();
    let registrosAtuais = typeof registrosGerador !== 'undefined' && Array.isArray(registrosGerador)
        ? registrosGerador.filter(registro => registro && typeof registro === 'object')
        : [];
    if (typeof window.obterGeradoresParaTransporteRetroativo === 'function') {
        const registrosNuvem = await window.obterGeradoresParaTransporteRetroativo(registrosAtuais);
        if (Array.isArray(registrosNuvem)) {
            registrosAtuais = registrosNuvem;
            registrosGerador = registrosNuvem;
        }
    }
    const registros = registrosAtuais;
    const registrosSemTransporte = registros.filter(registro =>
        registro.custoTransporte === null
        || registro.custoTransporte === undefined
        || Number(registro.custoTransporte) === 0
    );

    if (registros.length === 0) {
        mostrarToastCustos('⚠️ Não há registros de geradores para atualizar.');
        return;
    }

    const escolha = prompt(
        `Valor de transporte atual: ${formatarMoeda(valorTransporte)}\n`
        + `Registros existentes: ${registros.length}\n\n`
        + `Digite 1 para aplicar a todos (${registros.length}) ou 2 para aplicar `
        + `somente aos sem transporte (${registrosSemTransporte.length}).\n`
        + 'Cancelar para não alterar nada.',
        '2'
    );
    if (escolha === null) return;

    const aplicarATodos = escolha.trim() === '1';
    if (!aplicarATodos && escolha.trim() !== '2') {
        alert('Opção inválida. Digite 1 ou 2.');
        return;
    }

    const quantidadeAtualizada = aplicarATodos ? registros.length : registrosSemTransporte.length;
    if (quantidadeAtualizada === 0) {
        mostrarToastCustos('⚠️ Não há registros sem transporte para atualizar.');
        return;
    }

    const escopo = aplicarATodos ? 'todos os registros existentes' : 'os registros sem transporte';
    if (!confirm(
        `Aplicar ${formatarMoeda(valorTransporte)} a ${quantidadeAtualizada} gerador(es) (${escopo})?`
    )) return;

    try {
        const atualizados = aplicarCustoTransporteRetroativoGeradores(valorTransporte, aplicarATodos);
        const sincronizado = typeof window.sincronizarTransporteGeradoresNaNuvem === 'function'
            ? await window.sincronizarTransporteGeradoresNaNuvem(atualizados)
            : null;

        if (typeof calcularCustosPeriodo === 'function') {
            await calcularCustosPeriodo();
        }

        const resultadoNuvem = sincronizado === true
            ? ' localmente e na nuvem.'
            : sincronizado === false
                ? ' localmente, mas houve falha na sincronização com a nuvem.'
                : ' localmente; sem sessão/organização para sincronizar com a nuvem.';
        const mensagem = `✅ Transporte aplicado a ${atualizados.length} gerador(es)${resultadoNuvem}`;
        if (sincronizado === false && typeof mostrarToast === 'function') {
            mostrarToast(mensagem, 'aviso');
        } else {
            mostrarToastCustos(mensagem);
        }
    } catch (erro) {
        console.error('❌ Erro ao aplicar transporte retroativo aos geradores:', erro);
        if (typeof mostrarToast === 'function') {
            mostrarToast('❌ Não foi possível atualizar o transporte dos geradores.', 'erro');
        } else {
            alert('❌ Não foi possível atualizar o transporte dos geradores.');
        }
    }
}

// ============================================
// 📈 GRÁFICO, EXPORTAÇÃO E INICIALIZAÇÃO
// ============================================

function formatarMesGraficoCustos(chaveMes) {
    const [ano, mes] = chaveMes.split('-').map(Number);
    const data = new Date(ano, mes - 1, 1);
    const nomeMes = new Intl.DateTimeFormat('pt-BR', { month: 'short' })
        .format(data)
        .replace('.', '');
    return `${nomeMes.charAt(0).toUpperCase()}${nomeMes.slice(1)}/${String(ano).slice(-2)}`;
}

function criarGradienteGraficoCustos(canvas, cor) {
    const contexto = canvas.getContext('2d');
    if (!contexto) throw new Error('Não foi possível acessar o contexto do gráfico.');

    const gradiente = contexto.createLinearGradient(0, 0, 0, Math.max(canvas.height, 300));
    const cores = {
        '#00d2ff': ['rgba(0, 210, 255, 0.82)', 'rgba(0, 210, 255, 0.16)'],
        '#2ecc71': ['rgba(46, 204, 113, 0.82)', 'rgba(46, 204, 113, 0.16)']
    };
    const [corInicial, corFinal] = cores[cor] || [cor, cor];
    gradiente.addColorStop(0, corInicial);
    gradiente.addColorStop(1, corFinal);
    return gradiente;
}

async function exportarGraficoParaImagem(graficoAtivo) {
    try {
        if (typeof Chart === 'undefined') {
            throw new Error('Chart.js não está carregado.');
        }

        const canvasOrigem = typeof graficoAtivo === 'string'
            ? document.getElementById(graficoAtivo)
            : graficoAtivo?.canvas || graficoAtivo;
        const grafico = canvasOrigem && (
            Chart.getChart?.(canvasOrigem)
            || (graficoAtivo?.canvas === canvasOrigem ? graficoAtivo : null)
            || canvasOrigem._chart
        );

        if (!grafico?.canvas) {
            throw new Error('Não foi encontrado um gráfico ativo para exportar.');
        }

        const escala = Math.max(2, window.devicePixelRatio || 1);
        const largura = Math.round(grafico.width * escala);
        const altura = Math.round(grafico.height * escala);
        const canvasExportacao = document.createElement('canvas');
        canvasExportacao.width = largura;
        canvasExportacao.height = altura;

        const contexto = canvasExportacao.getContext('2d');
        if (!contexto) throw new Error('Não foi possível criar a imagem do gráfico.');

        contexto.fillStyle = '#151f1b';
        contexto.fillRect(0, 0, largura, altura);
        contexto.drawImage(grafico.canvas, 0, 0, largura, altura);

        const imagem = await new Promise((resolve, reject) => {
            canvasExportacao.toBlob(blob => {
                if (blob) resolve(blob);
                else reject(new Error('O navegador não conseguiu gerar o arquivo PNG.'));
            }, 'image/png');
        });
        const url = URL.createObjectURL(imagem);
        const link = document.createElement('a');
        link.href = url;
        link.download = `radiocalc-${grafico.canvas.id || 'grafico'}-${new Date().toISOString().slice(0, 10)}.png`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (erro) {
        console.error('❌ Erro ao exportar gráfico para PNG:', erro);
        alert('Não foi possível exportar o gráfico. Tente novamente.');
    }
}

function adicionarBotaoDownloadGrafico(grafico) {
    const canvas = grafico?.canvas;
    const card = canvas?.closest('.custos-chart-card');
    if (!canvas || !card) return;

    let cabecalho = card.querySelector('.custos-chart-header');
    if (!cabecalho) {
        cabecalho = document.createElement('div');
        cabecalho.className = 'custos-chart-header';

        const grupoTitulo = document.createElement('div');
        grupoTitulo.className = 'custos-chart-heading';
        card.querySelectorAll(':scope > h4, :scope > .custos-chart-subtitle').forEach(elemento => {
            grupoTitulo.appendChild(elemento);
        });
        cabecalho.appendChild(grupoTitulo);
        card.insertBefore(cabecalho, card.firstChild);
    }

    if (cabecalho.querySelector('.btn-export-chart')) return;

    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'btn-export-chart';
    botao.textContent = '📷 Baixar (PNG HD)';
    botao.setAttribute('aria-label', 'Baixar gráfico em PNG de alta resolução');
    botao.addEventListener('click', () => {
        const graficoAtual = typeof Chart !== 'undefined' && Chart.getChart?.(canvas);
        if (!graficoAtual) {
            console.error('❌ O gráfico não está mais ativo e não pode ser exportado.');
            alert('Este gráfico não está disponível para exportação.');
            return;
        }
        exportarGraficoParaImagem(graficoAtual);
    });
    cabecalho.appendChild(botao);
}

function renderizarGraficoCustos(porMesKits = {}, porMesGeradores = {}) {
    try {
        const canvas = document.getElementById('graficoCustos');
        if (!canvas) return;

        if (graficoCustosInstance) {
            graficoCustosInstance.destroy();
            graficoCustosInstance = null;
        }

        if (typeof Chart === 'undefined') {
            console.error('❌ Chart.js não está carregado.');
            return;
        }

        // 🔥 Registra o plugin ChartDataLabels (uma vez por sessão)
        if (typeof ChartDataLabels !== 'undefined' && !window._chartDataLabelsRegistered) {
            try {
                Chart.register(ChartDataLabels);
                window._chartDataLabelsRegistered = true;
                console.log('✅ ChartDataLabels registrado (na Análise)');
            } catch (e) {
                console.warn('⚠️ Erro ao registrar ChartDataLabels:', e);
            }
        } else if (typeof ChartDataLabels === 'undefined') {
            console.error('❌ ChartDataLabels NÃO carregado! Verifique o <script> no index.html.');
        }

        const meses = [...new Set([
            ...Object.keys(porMesKits || {}),
            ...Object.keys(porMesGeradores || {})
        ])].sort();

        graficoCustosInstance = new Chart(canvas.getContext('2d'), {
            type: 'bar',
            data: {
                labels: meses.map(formatarMesGraficoCustos),
                datasets: [
                    {
                        label: '📦 Kits',
                        data: meses.map(mes => Number(porMesKits?.[mes]) || 0),
                        backgroundColor: criarGradienteGraficoCustos(canvas, '#00d2ff'),
                        borderColor: '#00d2ff',
                        borderWidth: 1,
                        borderRadius: 6,
                        borderSkipped: false
                    },
                    {
                        label: '⚛️ Geradores',
                        data: meses.map(mes => Number(porMesGeradores?.[mes]) || 0),
                        backgroundColor: criarGradienteGraficoCustos(canvas, '#2ecc71'),
                        borderColor: '#2ecc71',
                        borderWidth: 1,
                        borderRadius: 6,
                        borderSkipped: false
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    x: {
                        stacked: true,
                        grid: { display: false },
                        ticks: {
                            color: '#b9c9bd',
                            maxRotation: 0,
                            autoSkip: true,
                            maxTicksLimit: 10,
                            font: { size: 10 }
                        },
                        border: { display: false }
                    },
                    y: {
                        stacked: true,
                        beginAtZero: true,
                        ticks: {
                            color: '#b9c9bd',
                            callback: valor => formatarMoeda(valor),
                            font: { size: 10 },
                            padding: 8
                        },
                        grid: { color: 'rgba(255,255,255,0.07)' },
                        border: { display: false }
                    }
                },
                plugins: {
                    legend: {
                        position: 'top',
                        labels: {
                            color: '#e5f1e9',
                            usePointStyle: true,
                            pointStyle: 'circle',
                            boxWidth: 8,
                            padding: 18
                        }
                    },
                    tooltip: {
                        backgroundColor: '#101a16',
                        titleColor: '#e5f1e9',
                        bodyColor: '#c7d8cd',
                        borderColor: 'rgba(255,255,255,0.12)',
                        borderWidth: 1,
                        padding: 12,
                        cornerRadius: 10,
                        callbacks: {
                            label: contexto => `${contexto.dataset.label}: ${formatarMoeda(contexto.raw)}`
                        }
                    },
                    datalabels: {
                        color: '#fff',
                        font: { weight: 'bold', size: 9 },
                        anchor: 'center',
                        align: 'center',
                        display: contexto => {
                            const valor = Number(contexto.dataset.data[contexto.dataIndex]) || 0;
                            const maiorValor = Math.max(...contexto.dataset.data.map(Number));
                            return valor > 0 && valor >= maiorValor * 0.1;
                        },
                        formatter: (valor) => {
                            if (!valor || valor === 0) return '';
                            if (valor >= 1000) return (valor / 1000).toFixed(1) + 'k';
                            return Number(valor).toFixed(0);
                        }
                    }
                }
            }
        });
        adicionarBotaoDownloadGrafico(graficoCustosInstance);
    } catch (erro) {
        console.error('❌ Erro ao renderizar gráfico de custos:', erro);
    }
}

function aplicarPeriodoDashboard(dias) {
    const campoInicio = document.getElementById('dashboardDataInicio');
    const campoFim = document.getElementById('dashboardDataFim');
    if (!campoInicio || !campoFim) return;

    const hoje = new Date();
    const dataInicio = new Date(hoje);
    dataInicio.setDate(dataInicio.getDate() - Number(dias));
    campoInicio.value = formatarDataInputCustos(dataInicio);
    campoFim.value = formatarDataInputCustos(hoje);
    return calcularDashboard();
}

function renderizarGraficosDashboard(dados) {
    if (typeof Chart === 'undefined') return;

    // 🔥 FORÇA o registro do plugin TODA VEZ (idempotente — registrar 2x não dá erro)
    if (typeof ChartDataLabels !== 'undefined') {
        try {
            Chart.register(ChartDataLabels);
            console.log('✅ ChartDataLabels registrado');
        } catch (e) {
            console.log('ℹ️ ChartDataLabels já registrado (ok)');
        }
    } else {
        console.error('❌ ChartDataLabels NÃO carregado! Verifique se o <script> do plugin está no index.html DEPOIS do Chart.js.');
    }

    const criarGrafico = (id, configuracao) => {
        const canvas = document.getElementById(id);
        if (!canvas) return;
        const graficoExistente = Chart.getChart?.(canvas) || canvas._chart;
        if (graficoExistente) graficoExistente.destroy();
        canvas._chart = new Chart(canvas.getContext('2d'), configuracao);
        adicionarBotaoDownloadGrafico(canvas._chart);
    };

    const meses = [...new Set([
        ...Object.keys(dados.custosKits.porMes || {}),
        ...Object.keys(dados.custosGeradores.porMes || {}),
        ...Object.keys(dados.dosesPorMes || {})
    ])].sort();

    const opcoesComuns = {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: {
                position: 'top',
                labels: {
                    color: '#e5f1e9',
                    usePointStyle: true,
                    pointStyle: 'circle',
                    boxWidth: 8,
                    padding: 16,
                    font: { size: 11 }
                }
            },
            tooltip: {
                backgroundColor: '#101a16',
                titleColor: '#e5f1e9',
                bodyColor: '#c7d8cd',
                borderColor: 'rgba(255,255,255,0.12)',
                borderWidth: 1,
                padding: 12,
                cornerRadius: 10
            }
        }
    };

    // ============================================
    // 📊 Gráfico 1: Custo por Mês (barras empilhadas)
    // ============================================
    criarGrafico('dashChartCustoMes', {
        type: 'bar',
        data: {
            labels: meses.map(formatarMesGraficoCustos),
            datasets: [
                {
                    label: '📦 Kits',
                    data: meses.map(mes => dados.custosKits.porMes[mes] || 0),
                    backgroundColor: criarGradienteGraficoCustos(document.getElementById('dashChartCustoMes'), '#00d2ff'),
                    borderColor: '#00d2ff',
                    borderRadius: 6,
                    borderSkipped: false
                },
                {
                    label: '⚛️ Geradores',
                    data: meses.map(mes => dados.custosGeradores.porMes[mes] || 0),
                    backgroundColor: criarGradienteGraficoCustos(document.getElementById('dashChartCustoMes'), '#2ecc71'),
                    borderColor: '#2ecc71',
                    borderRadius: 6,
                    borderSkipped: false
                }
            ]
        },
        options: {
            ...opcoesComuns,
            scales: {
                x: {
                    stacked: true,
                    grid: { display: false },
                    ticks: { color: '#b9c9bd', maxRotation: 0, autoSkip: true, maxTicksLimit: 10, font: { size: 10 } },
                    border: { display: false }
                },
                y: {
                    stacked: true,
                    beginAtZero: true,
                    ticks: { color: '#b9c9bd', callback: valor => formatarMoeda(valor), font: { size: 10 }, padding: 8 },
                    grid: { color: 'rgba(255,255,255,0.07)' },
                    border: { display: false }
                }
            },
            plugins: {
                ...opcoesComuns.plugins,
                datalabels: {
                    color: '#fff',
                    font: { weight: 'bold', size: 9 },
                    anchor: 'center',
                    align: 'center',
                    display: contexto => {
                        const valor = Number(contexto.dataset.data[contexto.dataIndex]) || 0;
                        const maiorValor = Math.max(...contexto.dataset.data.map(Number));
                        return valor > 0 && valor >= maiorValor * 0.1;
                    },
                    formatter: (valor) => {
                        if (!valor || valor === 0) return '';
                        return formatarMoeda(valor).replace('R$ ', '');
                    }
                }
            }
        }
    });

    // ============================================
    // 📈 Gráfico 2: Doses por Mês (linha)
    // ============================================
    criarGrafico('dashChartDosesMes', {
        type: 'line',
        data: {
            labels: meses.map(formatarMesGraficoCustos),
            datasets: [{
                label: '💉 Doses',
                data: meses.map(mes => dados.dosesPorMes[mes] || 0),
                borderColor: '#00d2ff',
                backgroundColor: 'rgba(0,210,255,0.15)',
                fill: true,
                tension: 0.35,
                borderWidth: 3,
                pointRadius: 3,
                pointHoverRadius: 6,
                pointBackgroundColor: '#00d2ff',
                pointBorderColor: '#151f1b',
                pointBorderWidth: 2
            }]
        },
        options: {
            ...opcoesComuns,
            scales: {
                x: {
                    grid: { display: false },
                    ticks: { color: '#b9c9bd', maxRotation: 0, autoSkip: true, maxTicksLimit: 10, font: { size: 10 } },
                    border: { display: false }
                },
                y: {
                    beginAtZero: true,
                    ticks: { color: '#b9c9bd', precision: 0, font: { size: 10 }, padding: 8 },
                    grid: { color: 'rgba(255,255,255,0.07)' },
                    border: { display: false }
                }
            },
            plugins: {
                ...opcoesComuns.plugins,
                datalabels: {
                    color: '#00d2ff',
                    font: { weight: 'bold', size: 10 },
                    align: 'top',
                    offset: 6,
                    display: contexto => contexto.dataset.data.length <= 8 && contexto.dataset.data[contexto.dataIndex] > 0,
                    formatter: (valor) => valor > 0 ? valor : ''
                }
            }
        }
    });

    // ============================================
    // 🍩 Gráfico 3: Categorias (rosca)
    // ============================================
    renderizarGraficoCategoriasDashboard(dados, criarGrafico, opcoesComuns);

    // ============================================
    // 📊 Gráfico 4: Quantidade de doses por radiofármaco
    // ============================================
    const radiofarmacos = dados.radiofarmacos || [];
    const topRadio = dados.topRadio || radiofarmacos.slice(0, 5);
    criarGrafico('dashChartTopRadio', {
        type: 'bar',
        data: {
            labels: topRadio.map(item => item.nome),
            datasets: [{
                label: 'Doses',
                data: topRadio.map(item => item.doses),
                backgroundColor: '#00d2ff',
                borderRadius: 5,
                borderSkipped: false
            }]
        },
        options: {
            ...opcoesComuns,
            indexAxis: 'y',
            layout: { padding: { right: 60 } },
            scales: {
                x: {
                    beginAtZero: true,
                    ticks: { color: '#b9c9bd', precision: 0, font: { size: 10 }, padding: 8 },
                    grid: { color: 'rgba(255,255,255,0.07)' },
                    border: { display: false },
                    grace: '5%'
                },
                y: {
                    ticks: { color: '#b9c9bd', font: { size: 10 } },
                    grid: { display: false },
                    border: { display: false }
                }
            },
            plugins: {
                ...opcoesComuns.plugins,
                legend: { display: false },
                datalabels: {
                    color: '#fff',
                    backgroundColor: 'rgba(0,210,255,0.35)',
                    borderRadius: 4,
                    padding: { top: 3, bottom: 3, left: 8, right: 8 },
                    font: { weight: 'bold', size: 11 },
                    anchor: contexto => {
                        const valor = Number(contexto.dataset.data[contexto.dataIndex]) || 0;
                        const maximo = Math.max(...contexto.dataset.data.map(Number).filter(Number.isFinite));
                        return maximo > 0 && valor / maximo >= 0.6 ? 'center' : 'end';
                    },
                    align: contexto => {
                        const valor = Number(contexto.dataset.data[contexto.dataIndex]) || 0;
                        const maximo = Math.max(...contexto.dataset.data.map(Number).filter(Number.isFinite));
                        return maximo > 0 && valor / maximo >= 0.6 ? 'center' : 'right';
                    },
                    offset: 4,
                    formatter: valor => valor > 0 ? `${valor} dose${valor > 1 ? 's' : ''}` : ''
                }
            }
        }
    });

    // ============================================
    // 🥧 Gráfico 5: Distribuição percentual por radiofármaco
    // ============================================
    const totalDosesRadiofarmacos = radiofarmacos.reduce(
        (total, item) => total + (Number(item.doses) || 0),
        0
    );
    const coresRadiofarmacos = [
        '#00d2ff', '#2ecc71', '#ffd166', '#ff6b6b', '#c084fc',
        '#ff9f43', '#4ecdc4', '#f368e0', '#a8e6cf', '#778beb',
        '#e056fd', '#f9ca24', '#6ab04c', '#eb4d4b', '#22a6b3'
    ];

    criarGrafico('dashChartPizzaRadio', {
        type: 'pie',
        data: {
            labels: radiofarmacos.map(item => item.nome),
            datasets: [{
                data: radiofarmacos.map(item => Number(item.doses) || 0),
                backgroundColor: radiofarmacos.map((_, index) =>
                    coresRadiofarmacos[index % coresRadiofarmacos.length]
                ),
                borderColor: '#151f1b',
                borderWidth: 2
            }]
        },
        options: {
            ...opcoesComuns,
            plugins: {
                ...opcoesComuns.plugins,
                legend: {
                    position: 'bottom',
                    labels: {
                        color: '#e5f1e9',
                        usePointStyle: true,
                        pointStyle: 'circle',
                        boxWidth: 8,
                        padding: 10,
                        font: { size: 10 },
                        generateLabels: grafico => grafico.data.labels.map((nome, index) => {
                            const doses = Number(grafico.data.datasets[0].data[index]) || 0;
                            const percentual = totalDosesRadiofarmacos > 0
                                ? (doses / totalDosesRadiofarmacos * 100).toFixed(1)
                                : '0.0';
                            return {
                                text: `${nome} (${percentual}%)`,
                                fillStyle: coresRadiofarmacos[index % coresRadiofarmacos.length],
                                strokeStyle: '#151f1b',
                                lineWidth: 2,
                                hidden: false,
                                index
                            };
                        })
                    }
                },
                tooltip: {
                    callbacks: {
                        label: contexto => {
                            const doses = Number(contexto.raw) || 0;
                            const percentual = totalDosesRadiofarmacos > 0
                                ? (doses / totalDosesRadiofarmacos * 100).toFixed(1)
                                : '0.0';
                            const nome = contexto.label || 'Não informado';
                            return `${nome}: ${percentual}% (${doses} dose${doses === 1 ? '' : 's'})`;
                        }
                    }
                },
                datalabels: {
                    color: '#fff',
                    backgroundColor: 'rgba(16, 26, 22, 0.78)',
                    borderRadius: 5,
                    padding: 4,
                    font: { weight: 'bold', size: 9 },
                    display: 'auto',
                    formatter: (valor, contexto) => {
                        if (Number(valor) <= 0) return '';
                        const percentual = totalDosesRadiofarmacos > 0
                            ? (Number(valor) / totalDosesRadiofarmacos * 100).toFixed(1)
                            : 0;
                        const nome = contexto.chart.data.labels[contexto.dataIndex];
                        const doses = Number(valor) || 0;
                        return `${nome}\n${doses} dose${doses === 1 ? '' : 's'} · ${percentual}%`;
                    }
                }
            }
        }
    });
}

function renderizarGraficoCategoriasDashboard(dados, criarGrafico, opcoesComuns) {
    criarGrafico('dashChartCategorias', {
        type: 'doughnut',
        data: {
            labels: ['📦 Kits', '⚛️ Geradores'],
            datasets: [{
                data: [dados.custosKits.total, dados.custosGeradores.total],
                backgroundColor: ['#00d2ff', '#2ecc71'],
                borderColor: 'rgba(229, 241, 233, 0.72)',
                borderWidth: 2,
                spacing: 3,
                hoverOffset: 6
            }]
        },
        options: {
            ...opcoesComuns,
            cutout: '70%',
            plugins: {
                ...opcoesComuns.plugins,
                tooltip: {
                    ...opcoesComuns.plugins.tooltip,
                    callbacks: {
                        label: contexto => `${contexto.label}: ${formatarMoeda(contexto.raw)}`
                    }
                },
                datalabels: {
                    color: '#fff',
                    backgroundColor: 'rgba(16, 26, 22, 0.78)',
                    borderRadius: 5,
                    padding: 5,
                    font: { weight: 'bold', size: 10 },
                    display: 'auto',
                    formatter: (valor, contexto) => {
                        if (Number(valor) <= 0) return '';
                        const total = contexto.dataset.data.reduce((s, v) => s + (Number(v) || 0), 0);
                        const perc = total > 0 ? ((valor / total) * 100).toFixed(1) : 0;
                        const categoria = contexto.chart.data.labels[contexto.dataIndex];
                        return `${categoria}\n${formatarMoeda(valor)} · ${perc}%`;
                    },
                    textAlign: 'center'
                }
            }
        }
    });
}

function normalizarChaveRadiofarmaco(nome) {
    return String(nome || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '');
}

function ehRadiofarmacoSemKit(nome) {
    const chave = normalizarChaveRadiofarmaco(nome);
    const contemKitConhecido = KITS_CUSTOS.some(kit =>
        chave.includes(normalizarChaveRadiofarmaco(kit))
    ) || chave.includes('SESTAMIBI');
    if (contemKitConhecido) return false;

    return [
        'TC99M', '99MTC', 'TECNECIO99M', '99MTECNECIO',
        'PERTECNETATO', 'PERTECNETATODESODIO', 'PERTECNETATO99M',
        'TC99MPERTECNETATO'
    ].includes(chave)
        || chave.startsWith('TC99M')
        || chave.startsWith('99MTC')
        || chave.startsWith('TECNECIO99M')
        || chave.startsWith('99MTECNECIO')
        || chave.includes('PERTECNETATO');
}

function resolverCodigoKitRadiofarmaco(nome, tabelaPrecos) {
    const chave = normalizarChaveRadiofarmaco(nome);
    if (!chave || ehRadiofarmacoSemKit(chave)) return null;

    const aliases = {
        SESTAMIBI: 'MIBI'
    };
    const chaveCanonica = aliases[chave] || chave;
    const codigos = Object.keys(tabelaPrecos || {});
    const codigoCorrespondente = codigos
        .sort((a, b) => normalizarChaveRadiofarmaco(b).length - normalizarChaveRadiofarmaco(a).length)
        .find(codigo => {
            const codigoNormalizado = normalizarChaveRadiofarmaco(codigo);
            const nomeAmigavel = typeof getNomeKit === 'function' ? getNomeKit(codigo) : codigo;
            const nomeAmigavelNormalizado = normalizarChaveRadiofarmaco(nomeAmigavel);
            return codigoNormalizado === chaveCanonica
                || nomeAmigavelNormalizado === chave
                || (codigoNormalizado.length >= 3 && chave.includes(codigoNormalizado));
        });

    return aliases[codigoCorrespondente] || codigoCorrespondente || chaveCanonica;
}

function obterPrecoKitRadiofarmaco(codigoKit, tabelaPrecos) {
    if (!codigoKit || !tabelaPrecos) return 0;

    const codigoNormalizado = normalizarChaveRadiofarmaco(codigoKit);
    const aliases = codigoNormalizado === 'MIBI' || codigoNormalizado === 'SESTAMIBI'
        ? ['MIBI', 'SESTAMIBI']
        : [codigoNormalizado];
    const codigos = Object.keys(tabelaPrecos);
    const codigoPreco = codigos.find(codigo =>
        aliases.includes(normalizarChaveRadiofarmaco(codigo))
    ) || codigos
        .filter(codigo => {
            const chavePreco = normalizarChaveRadiofarmaco(codigo);
            return chavePreco && aliases.some(alias =>
                chavePreco.includes(alias) || alias.includes(chavePreco)
            );
        })
        .sort((codigoA, codigoB) =>
            normalizarChaveRadiofarmaco(codigoA).length
            - normalizarChaveRadiofarmaco(codigoB).length
        )[0];
    return Number.parseFloat(tabelaPrecos[codigoPreco]) || 0;
}

function calcularCustoRealPorRadiofarmaco(
    resumo,
    precoPorMci,
    dtIni,
    dtFim,
    historico = typeof historicoMovimentacoes !== 'undefined' ? historicoMovimentacoes : [],
    tabelaPrecos = typeof precosKits !== 'undefined' ? precosKits : {}
) {
    const eventos = Array.isArray(historico) ? historico : [];
    const precoMci = Number(precoPorMci) || 0;

    return Object.values(resumo || {}).map(item => {
        const codigoKit = resolverCodigoKitRadiofarmaco(item.nome, tabelaPrecos);
        let frascosUsados = 0;

        if (codigoKit) {
            eventos.forEach(evento => {
                if (String(evento?.tipoMovimento || '').toLowerCase() !== 'saida') return;

                const dataEvento = obterDataTimestamp(evento.timestamp || evento.dataHora);
                const timestamp = dataEvento?.getTime();
                if (!Number.isFinite(timestamp) || timestamp < dtIni || timestamp > dtFim) return;

                const codigoEvento = resolverCodigoKitRadiofarmaco(evento.tipoKit, tabelaPrecos);
                if (codigoEvento === codigoKit) {
                    frascosUsados += Number(evento.quantidade) || 0;
                }
            });
        }

        const custoTc99m = (Number(item.atividade) || 0) * precoMci;
        const custoKit = frascosUsados * obterPrecoKitRadiofarmaco(codigoKit, tabelaPrecos);
        const custoReal = custoTc99m + custoKit;

        return {
            ...item,
            codigoKit,
            frascosUsados,
            custoTc99m,
            custoKit,
            custoReal,
            custoPorDose: Number(item.doses) > 0 ? custoReal / Number(item.doses) : 0
        };
    });
}

function renderizarTabelaResumoDashboard(itens) {
    const corpo = document.getElementById('dashTabelaResumo');
    if (!corpo) return;

    const cabecalho = corpo.closest('table')?.querySelector('thead tr');
    if (cabecalho) {
        cabecalho.innerHTML = `
            <th style="padding: 11px; text-align: left; color: #9cdeea;">Radiofármaco</th>
            <th style="padding: 11px; text-align: right; color: #9cdeea;">Doses</th>
            <th style="padding: 11px; text-align: right; color: #9cdeea;">Atividade</th>
            <th style="padding: 11px; text-align: right; color: #9cdeea;">Custo Geradores Rateado</th>
            <th style="padding: 11px; text-align: right; color: #9cdeea;">Custo Kit</th>
            <th style="padding: 11px; text-align: right; color: #9cdeea;">Custo Real</th>
            <th style="padding: 11px; text-align: right; color: #9cdeea;">Custo/Dose</th>`;
    }

    const itensOrdenados = (Array.isArray(itens) ? itens : [])
        .slice()
        .sort((a, b) => b.doses - a.doses);
    if (!itensOrdenados.length) {
        corpo.innerHTML = '<tr><td colspan="7" style="padding: 25px; text-align: center; color: #718579;">Nenhum dado no período.</td></tr>';
        return;
    }

    corpo.innerHTML = itensOrdenados.map(item => {
        const nomeExibicao = item.codigoKit && typeof getNomeKit === 'function'
            ? getNomeKit(item.codigoKit)
            : item.nome;
        return `<tr style="border-top: 1px solid rgba(255,255,255,0.06);">
            <td style="padding: 10px; color: #fff;">${escaparHtmlCusto(nomeExibicao)}</td>
            <td style="padding: 10px; text-align: right; color: #b9c9bd;">${item.doses}</td>
            <td style="padding: 10px; text-align: right; color: #b9c9bd;">${(Number(item.atividade) || 0).toFixed(2)} mCi</td>
            <td style="padding: 10px; text-align: right; color: #b9c9bd;">${formatarMoeda(item.custoTc99m)}</td>
            <td style="padding: 10px; text-align: right; color: #b9c9bd;">${formatarMoeda(item.custoKit)}</td>
            <td style="padding: 10px; text-align: right; color: #b9c9bd;">${formatarMoeda(item.custoReal)}</td>
            <td style="padding: 10px; text-align: right; color: #b9c9bd;">${formatarMoeda(item.custoPorDose)}</td>
        </tr>`;
    }).join('');
}

async function atualizarDashboardUnificado() {
    try {
        const campoInicio = document.getElementById('dashboardDataInicio');
        const campoFim = document.getElementById('dashboardDataFim');
        if (!campoInicio || !campoFim) {
            throw new Error('Os campos de período do dashboard não foram encontrados.');
        }
        if (!campoInicio?.value || !campoFim?.value) {
            const hoje = new Date();
            const inicio = new Date(hoje);
            inicio.setDate(inicio.getDate() - 90);
            if (campoInicio) campoInicio.value = formatarDataInputCustos(inicio);
            if (campoFim) campoFim.value = formatarDataInputCustos(hoje);
        }
        const dtIni = new Date(`${campoInicio.value}T00:00:00`).getTime();
        const dtFim = new Date(`${campoFim.value}T23:59:59.999`).getTime();
        if (Number.isNaN(dtIni) || Number.isNaN(dtFim) || dtIni > dtFim) {
            alert('Informe um período válido: a data inicial deve ser anterior ou igual à data final.');
            return null;
        }

        const custosGeradores = await calcularCustosGeradores(dtIni, dtFim);
        const custosKits = calcularCustosKits(dtIni, dtFim);
        ultimoResultadoCustosKits = custosKits;
        ultimoResultadoCustosGeradores = custosGeradores;
        renderizarCustosKits(custosKits);
        renderizarCustosGeradores(custosGeradores);

        const doses = typeof dosesAdministradas !== 'undefined' && Array.isArray(dosesAdministradas)
            ? dosesAdministradas : [];
        const dosesPeriodo = doses.filter(dose => {
            const timestamp = new Date(`${dose?.data}T00:00:00`).getTime();
            return dose?.data && !Number.isNaN(timestamp) && timestamp >= dtIni && timestamp <= dtFim;
        });
        const diasCorridos = Math.floor(
            (new Date(`${campoFim.value}T00:00:00`).getTime()
                - new Date(`${campoInicio.value}T00:00:00`).getTime()) / 86400000
        ) + 1;
        const diasProdutivos = new Set(dosesPeriodo.map(dose => dose.data)).size;
        const historico = typeof historicoMovimentacoes !== 'undefined' ? historicoMovimentacoes : [];
        const kitsUsados = historico.reduce((total, evento) => {
            const timestamp = obterDataTimestamp(evento?.timestamp || evento?.dataHora)?.getTime();
            const tipoMovimento = String(evento?.tipoMovimento || '')
                .trim()
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '');
            return (tipoMovimento === 'saida' || tipoMovimento === 'consumo')
                && timestamp >= dtIni && timestamp <= dtFim
                ? total + (Number(evento.quantidade) || 0) : total;
        }, 0);
        const atividadeTotal = dosesPeriodo.reduce((total, dose) => total + (Number(dose.atividade) || 0), 0);
        const resumo = {};
        const dosesPorMes = {};
        dosesPeriodo.forEach(dose => {
            const nome = String(dose.radiofarmaco || 'Não informado');
            if (!resumo[nome]) resumo[nome] = { nome, doses: 0, atividade: 0 };
            resumo[nome].doses += 1;
            resumo[nome].atividade += Number(dose.atividade) || 0;
            const mes = dose.data.slice(0, 7);
            dosesPorMes[mes] = (dosesPorMes[mes] || 0) + 1;
        });
        const precoPorMci = atividadeTotal > 0 ? custosGeradores.totalParaMci / atividadeTotal : 0;
        const historicoParaResumo = typeof historicoMovimentacoes !== 'undefined'
            ? historicoMovimentacoes
            : [];
        const resumoCustos = calcularCustoRealPorRadiofarmaco(
            resumo,
            precoPorMci,
            dtIni,
            dtFim,
            historicoParaResumo,
            precosKits
        );
        const total = custosKits.total + custosGeradores.total;
        const KPIs = {
            doses: dosesPeriodo.length,
            kits: kitsUsados,
            geradores: custosGeradores.detalhes.length
        };
        const atualizarIndicador = (id, valor) => {
            const elemento = document.getElementById(id);
            if (elemento) elemento.textContent = valor;
        };
        atualizarIndicador('dashCustoTotal', formatarMoeda(total));
        atualizarIndicador('dashDoses', KPIs.doses.toLocaleString('pt-BR'));
        atualizarIndicador('dashKits', KPIs.kits.toLocaleString('pt-BR'));
        atualizarIndicador('dashGeradores', KPIs.geradores.toLocaleString('pt-BR'));
        atualizarIndicador('dashCustoMci', atividadeTotal > 0 ? formatarMoeda(precoPorMci) : '—');
        atualizarIndicador('dashCustoDose', KPIs.doses > 0 ? formatarMoeda(total / KPIs.doses) : '—');
        atualizarIndicador('dashCustoDiaCorrido', diasCorridos > 0 ? formatarMoeda(total / diasCorridos) : '—');
        atualizarIndicador('dashCustoDiaProdutivo', diasProdutivos > 0 ? formatarMoeda(total / diasProdutivos) : '—');

        const totalGeradoresEl = document.getElementById('custoTotalGeradores');
        const totalGeralEl = document.getElementById('custoTotalGeral');
        if (totalGeradoresEl) totalGeradoresEl.textContent = formatarMoeda(custosGeradores.total);
        if (totalGeralEl) totalGeralEl.textContent = formatarMoeda(custosKits.total + custosGeradores.total);

        const radiofarmacos = Object.values(resumo).sort((a, b) => b.doses - a.doses);
        const topRadio = radiofarmacos.slice(0, 5);
        renderizarGraficosDashboard({ custosKits, custosGeradores, dosesPorMes, topRadio, radiofarmacos });
        renderizarTabelaResumoDashboard(resumoCustos);
        const indicadoresMci = calcularCustoPorMci(
            dtIni,
            dtFim,
            custosGeradores.total,
            custosGeradores.totalParaMci
        );
        renderizarCustoPorMci(indicadoresMci);
        console.log('✅ Dashboard unificado atualizado:', { custosKits, custosGeradores, KPIs });
        return { kits: custosKits, geradores: custosGeradores, resumo: resumoCustos, KPIs };
    } catch (erro) {
        console.error('❌ Erro ao atualizar dashboard unificado:', erro);
        alert('Não foi possível atualizar o dashboard do período selecionado.');
        return null;
    }
}

function calcularDashboard() {
    return atualizarDashboardUnificado();
}

function exportarCustosExcel() {
    try {
        if (typeof XLSX === 'undefined') {
            alert('❌ A biblioteca XLSX não está carregada.');
            return;
        }

        const inicio = document.getElementById('dashboardDataInicio')?.value || '';
        const fim = document.getElementById('dashboardDataFim')?.value || '';

        const dadosKits = [['Kit', 'Preço Unitário por Frasco', 'Qtd. de Frascos', 'Subtotal', '%']];
        Object.entries(ultimoResultadoCustosKits.porKit)
            .sort(([, itemA], [, itemB]) => itemB.subtotal - itemA.subtotal)
            .forEach(([kit, item]) => {
                const percentual = ultimoResultadoCustosKits.total > 0
                    ? (item.subtotal / ultimoResultadoCustosKits.total) * 100
                    : 0;
                const nomeKit = typeof getNomeKit === 'function' ? getNomeKit(kit) : kit;
                dadosKits.push([nomeKit, item.precoUnit, item.quantidade, item.subtotal, percentual / 100]);
            });
        dadosKits.push(['TOTAL', '', '', ultimoResultadoCustosKits.total, 1]);

        const dadosGeradores = [['Lote', 'Data', 'Atividade', 'Preço da Atividade', 'Transporte', 'Total Gerador']];
        ultimoResultadoCustosGeradores.detalhes.forEach(item => {
            dadosGeradores.push([
                item.lote,
                item.dataRecebimento,
                item.atividade,
                item.preco,
                item.custoTransporte,
                item.custoTotal
            ]);
        });
        dadosGeradores.push(['TOTAL', '', '', '', '', ultimoResultadoCustosGeradores.total]);

        const indicadores = calcularCustoPorMci(
            new Date(`${inicio}T00:00:00`).getTime(),
            new Date(`${fim}T23:59:59.999`).getTime(),
            ultimoResultadoCustosGeradores.total,
            ultimoResultadoCustosGeradores.totalParaMci
        );

        const dadosCustoPorMci = [
            ['Indicador', 'Valor'],
            ['Período', `${inicio || 'N/A'} até ${fim || 'N/A'}`],
            ['Total pago em Geradores, incluindo transporte (R$)', ultimoResultadoCustosGeradores.total],
            ['Base de geradores usada no R$/mCi (R$)', indicadores.totalParaMci],
            ['Atividade Administrada (mCi)', indicadores.atividadeTotal],
            ['Total de Doses Registradas', indicadores.totalDoses],
            ['Custo Médio por mCi (R$/mCi)', indicadores.custoPorMci],
            ['Custo Médio por Paciente (R$)', indicadores.custoPorPaciente],
            ['Observação', `Transporte ${incluirTransporteNoMci ? 'incluído' : 'não incluído'} no cálculo do R$/mCi.`]
        ];

        const pasta = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(pasta, XLSX.utils.aoa_to_sheet(dadosKits), 'Kits');
        XLSX.utils.book_append_sheet(pasta, XLSX.utils.aoa_to_sheet(dadosGeradores), 'Geradores');
        XLSX.utils.book_append_sheet(pasta, XLSX.utils.aoa_to_sheet(dadosCustoPorMci), 'Custo por mCi');
        XLSX.writeFile(pasta, `Custos_${formatarDataInputCustos(new Date())}.xlsx`);
    } catch (erro) {
        console.error('❌ Erro ao exportar custos:', erro);
        alert('⚠️ Não foi possível exportar os custos.');
    }
}

async function verificarAdminCustos() {
    try {
        if (typeof verificarAdmin === 'function') {
            return await verificarAdmin();
        }

        if (typeof firebase === 'undefined' || !firebase.auth || !firebase.firestore) return false;
        const usuario = firebase.auth().currentUser;
        if (!usuario) return false;

        const documento = await firebase.firestore().collection('users').doc(usuario.uid).get();
        return documento.exists && documento.data()?.role === 'admin';
    } catch (erro) {
        console.error('❌ Erro ao verificar administrador de custos:', erro);
        return false;
    }
}

async function inicializarModuloCustos() {
    try {
        carregarPrecosKits();
        carregarPrecosGeradores();
        await carregarPrecosCustosNuvem();

        const card = document.getElementById('cardCustos');
        if (card) card.style.display = 'none';
        if (card && await verificarAdminCustos()) {
            card.style.display = '';
        }

    } catch (erro) {
        console.error('❌ Erro ao inicializar módulo de custos:', erro);
    }
}

async function atualizarAcessoModuloCustos() {
    const card = document.getElementById('cardCustos');
    const modal = document.getElementById('modalCustos');
    const isAdmin = await verificarAdminCustos();

    if (card) card.style.display = isAdmin ? '' : 'none';
    if (!isAdmin && modal) modal.style.display = 'none';
}

// ============================================
// 🪟 MODAL E ABAS
// ============================================

function formatarDataInputCustos(data) {
    const ano = data.getFullYear();
    const mes = String(data.getMonth() + 1).padStart(2, '0');
    const dia = String(data.getDate()).padStart(2, '0');
    return `${ano}-${mes}-${dia}`;
}

function consolidarDashboardCustos() {
    try {
        const abaAnalise = document.getElementById('abaCustosAnalise');
        const tabelaDestino = document.getElementById('custosTabelasCompra');
        const grupoTabelas = abaAnalise?.querySelector('.custos-analysis-grid > div');
        const elementosTabela = grupoTabelas ? Array.from(grupoTabelas.children) : [];

        if (abaAnalise && (!tabelaDestino || elementosTabela.length < 4)) {
            throw new Error('Não foi possível localizar as tabelas de custos para unificar o dashboard.');
        }

        if (abaAnalise && tabelaDestino) {
            for (let indice = 0; indice < 4; indice += 2) {
                const cartao = document.createElement('article');
                cartao.className = 'custos-summary-card';
                cartao.append(elementosTabela[indice], elementosTabela[indice + 1]);
                tabelaDestino.appendChild(cartao);
            }

            if (graficoCustosInstance) {
                graficoCustosInstance.destroy();
                graficoCustosInstance = null;
            }
            abaAnalise.remove();
        }

        const gridKpis = document.querySelector('#abaCustosDashboard .custos-kpi-grid:not(.custos-kpi-grid--secondary)');
        const gridKpisSecundario = document.querySelector('#abaCustosDashboard .custos-kpi-grid--secondary');
        if (gridKpis && gridKpisSecundario) {
            Array.from(gridKpisSecundario.children).slice(0, 2).forEach(card => gridKpis.appendChild(card));
            gridKpisSecundario.remove();
        }
    } catch (erro) {
        console.error('❌ Erro ao consolidar a interface do dashboard de custos:', erro);
    }
}

async function abrirModalCustos() {
    try {
        if (!await verificarAdminCustos()) {
            const modalBloqueado = document.getElementById('modalCustos');
            if (modalBloqueado) modalBloqueado.style.display = 'none';
            console.warn('🔒 Acesso negado ao módulo de custos.');
            return;
        }

        const modal = document.getElementById('modalCustos');
        if (!modal) {
            console.error('❌ Modal de custos não encontrado.');
            return;
        }

        // ============================================
        // 🔇 SILENCIA TOASTS DURANTE CARREGAMENTO EM LOTE
        // ============================================
        window._silenciarToastsCustos = true;
        console.log('☁️ Carregando dados necessários para análise de custos (toasts suprimidos)...');

        try {
            if (typeof carregarEstoqueDaNuvem === 'function') {
                console.log('📦 Carregando estoque da nuvem...');
                await carregarEstoqueDaNuvem();
            }
        } catch (erroEstoque) {
            console.warn('⚠️ Erro ao carregar estoque da nuvem:', erroEstoque);
        }

        try {
            if (typeof carregarDosesDaNuvem === 'function') {
                console.log('💉 Carregando doses da nuvem...');
                await carregarDosesDaNuvem();
            }
        } catch (erroDoses) {
            console.warn('⚠️ Erro ao carregar doses da nuvem:', erroDoses);
        }

        // 🔇 Desliga a flag (com try/finally garantindo que SEMPRE desliga)
        window._silenciarToastsCustos = false;
        console.log('✅ Dados carregados para análise de custos!');
        // ============================================

        carregarPrecosKits();
        carregarPrecosGeradores();
        await carregarPrecosCustosNuvem();
        atualizarBotaoTransporteMci();

        const hoje = new Date();
        const dataInicio = new Date(hoje);
        dataInicio.setDate(dataInicio.getDate() - 90);

        const campoInicio = document.getElementById('dashboardDataInicio');
        const campoFim = document.getElementById('dashboardDataFim');
        if (campoInicio) campoInicio.value = formatarDataInputCustos(dataInicio);
        if (campoFim) campoFim.value = formatarDataInputCustos(hoje);

        renderizarListaPrecosKits();
        renderizarListaPrecosGeradores();
        renderizarPrecoTransporteGerador();
        renderizarHistoricoAlteracoes();
        modal.style.display = 'flex';
        await trocarAbaCustos('dashboard');
    } catch (erro) {
        // 🔇 Garante que a flag é desligada mesmo em caso de erro
        window._silenciarToastsCustos = false;
        console.error('❌ Erro ao abrir modal de custos:', erro);
    }
}

function fecharModalCustos() {
    try {
        const modal = document.getElementById('modalCustos');
        if (modal) modal.style.display = 'none';
    } catch (erro) {
        console.error('❌ Erro ao fechar modal de custos:', erro);
    }
}

async function trocarAbaCustos(aba) {
    try {
        const abaSolicitada = aba === 'analise' ? 'dashboard' : aba;
        const abas = {
            dashboard: document.getElementById('abaCustosDashboard'),
            precos: document.getElementById('abaCustosPrecos'),
            historico: document.getElementById('abaCustosHistorico')
        };
        if (!Object.hasOwn(abas, abaSolicitada)) {
            console.error(`❌ Aba de custos desconhecida: ${aba}`);
            return;
        }

        Object.entries(abas).forEach(([nomeAba, elemento]) => {
            if (elemento) {
                elemento.style.display = nomeAba === abaSolicitada
                    ? (nomeAba === 'dashboard' ? 'grid' : 'block')
                    : 'none';
            }
        });

        const botoes = {
            dashboard: document.querySelector(".custos-tabs [onclick=\"trocarAbaCustos('dashboard')\"]"),
            precos: document.querySelector(".custos-tabs [onclick=\"trocarAbaCustos('precos')\"]"),
            historico: document.querySelector(".custos-tabs [onclick=\"trocarAbaCustos('historico')\"]")
        };

        Object.entries(botoes).forEach(([nomeAba, botao]) => {
            if (!botao) return;
            const ativo = nomeAba === abaSolicitada;
            botao.style.borderBottom = ativo ? `3px solid ${nomeAba === 'dashboard' ? '#00d2ff' : '#2ecc71'}` : '1px solid rgba(255,255,255,0.12)';
            botao.style.color = ativo ? (nomeAba === 'dashboard' ? '#00d2ff' : '#2ecc71') : '#a8b8ae';
            botao.style.background = ativo ? (nomeAba === 'dashboard' ? 'rgba(0,210,255,0.2)' : 'rgba(46,204,113,0.2)') : 'rgba(255,255,255,0.04)';
            botao.setAttribute('aria-selected', String(ativo));
        });

        if (abaSolicitada === 'dashboard') {
            const campoInicio = document.getElementById('dashboardDataInicio');
            const campoFim = document.getElementById('dashboardDataFim');
            if (!campoInicio?.value || !campoFim?.value) {
                const hoje = new Date();
                const dataInicio = new Date(hoje);
                dataInicio.setDate(dataInicio.getDate() - 90);
                if (campoInicio) campoInicio.value = formatarDataInputCustos(dataInicio);
                if (campoFim) campoFim.value = formatarDataInputCustos(hoje);
            }

            await calcularDashboard();
        }
    } catch (erro) {
        console.error('❌ Erro ao trocar aba de custos:', erro);
    }
}

function aplicarPeriodoRapidoCustos(dias) {
    try {
        const campoInicio = document.getElementById('dashboardDataInicio');
        const campoFim = document.getElementById('dashboardDataFim');
        if (!campoInicio || !campoFim) return;

        const hoje = new Date();
        const dataInicio = new Date(hoje);
        dataInicio.setDate(dataInicio.getDate() - Number(dias));

        campoInicio.value = formatarDataInputCustos(dataInicio);
        campoFim.value = formatarDataInputCustos(hoje);

        return atualizarDashboardUnificado();
    } catch (erro) {
        console.error('❌ Erro ao aplicar período rápido de custos:', erro);
    }
}

// Compatibilidade com os atalhos já presentes no HTML do modal.
function aplicarPeriodoCustos(dias) {
    aplicarPeriodoRapidoCustos(dias);
}

// ============================================
// 🌐 EXPORTAÇÃO GLOBAL
// ============================================

window.carregarPrecosKits = carregarPrecosKits;
window.carregarPrecosGeradores = carregarPrecosGeradores;
window.salvarPrecosKitsStorage = salvarPrecosKitsStorage;
window.salvarPrecosGeradoresStorage = salvarPrecosGeradoresStorage;
window.carregarPrecosCustosNuvem = carregarPrecosCustosNuvem;
window.salvarPrecosCustosNuvem = salvarPrecosCustosNuvem;
window.importarPrecosCustosNuvem = importarPrecosCustosNuvem;
window.salvarPrecosCustosNuvemManual = salvarPrecosCustosNuvemManual;
window.alternarTransporteNoMci = alternarTransporteNoMci;
window.formatarMoeda = formatarMoeda;
window.calcularCustosPeriodo = calcularCustosPeriodo;
window.calcularCustoPorMci = calcularCustoPorMci;
window.calcularCustosKits = calcularCustosKits;
window.calcularCustosGeradores = calcularCustosGeradores;
window.renderizarCustosKits = renderizarCustosKits;
window.renderizarCustosGeradores = renderizarCustosGeradores;
window.renderizarCustoPorMci = renderizarCustoPorMci;
window.renderizarGraficoCustos = renderizarGraficoCustos;
window.exportarGraficoParaImagem = exportarGraficoParaImagem;
window.adicionarBotaoDownloadGrafico = adicionarBotaoDownloadGrafico;
window.exportarCustosExcel = exportarCustosExcel;
window.verificarAdminCustos = verificarAdminCustos;
window.inicializarModuloCustos = inicializarModuloCustos;
window.atualizarAcessoModuloCustos = atualizarAcessoModuloCustos;
window.renderizarListaPrecosKits = renderizarListaPrecosKits;
window.renderizarListaPrecosGeradores = renderizarListaPrecosGeradores;
window.salvarTodosPrecos = salvarTodosPrecos;
window.salvarTodosOsPrecos = salvarTodosPrecos;
window.restaurarPrecosPadrao = restaurarPrecosPadrao;
window.aplicarTransporteRetroativo = aplicarTransporteRetroativo;
window.registrarAlteracaoPreco = registrarAlteracaoPreco;
window.renderizarHistoricoAlteracoes = renderizarHistoricoAlteracoes;
window.obterUsuarioAtual = obterUsuarioAtual;
window.abrirModalCustos = abrirModalCustos;
window.fecharModalCustos = fecharModalCustos;
window.trocarAbaCustos = trocarAbaCustos;
window.aplicarPeriodoDashboard = aplicarPeriodoDashboard;
window.calcularDashboard = calcularDashboard;
window.atualizarDashboardUnificado = atualizarDashboardUnificado;
window.renderizarGraficosDashboard = renderizarGraficosDashboard;
window.renderizarGraficoCategoriasDashboard = renderizarGraficoCategoriasDashboard;
window.renderizarTabelaResumoDashboard = renderizarTabelaResumoDashboard;
window.aplicarPeriodoRapidoCustos = aplicarPeriodoRapidoCustos;
window.aplicarPeriodoCustos = aplicarPeriodoCustos;

window.addEventListener('DOMContentLoaded', () => {
    consolidarDashboardCustos();
    carregarPrecosKits();
    carregarPrecosGeradores();
    try {
        const historicoSalvo = localStorage.getItem(STORAGE_HISTORICO_PRECOS);
        historicoAlteracoesPrecos = historicoSalvo ? JSON.parse(historicoSalvo) : [];
        if (!Array.isArray(historicoAlteracoesPrecos)) historicoAlteracoesPrecos = [];
    } catch (erro) {
        console.error('❌ Erro ao carregar histórico de preços:', erro);
        historicoAlteracoesPrecos = [];
    }
    inicializarModuloCustos();
});

document.addEventListener('userLoggedIn', atualizarAcessoModuloCustos);
document.addEventListener('userLoggedOut', () => {
    const card = document.getElementById('cardCustos');
    const modal = document.getElementById('modalCustos');
    if (card) card.style.display = 'none';
    if (modal) modal.style.display = 'none';
});
