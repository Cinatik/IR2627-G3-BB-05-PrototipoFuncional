/**
 * Interfaz de planta (index.html): tablet y móvil de operarios, jefes y gerente.
 *
 * Código de interfaz del prototipo validado, movido a un módulo ES. Los datos
 * de dominio (tolvas, procesos, incidencias...) son los del almacén compartido
 * con gerencia.html y se guardan en localStorage; appState solo guarda aquí el
 * estado de la pantalla.
 */
import { COOPERATIVA } from '../config.js';
import { ETIQUETAS } from '../dominio/etiquetas.js';
import { ErrorNegocio } from '../errores.js';
import * as trazabilidad from '../servicios/consultaTrazabilidad.js';
import * as incidencias from '../servicios/gestionIncidencias.js';
import * as sinConexion from '../servicios/modoSinConexion.js';
import * as produccion from '../servicios/registroProduccion.js';
import * as usuarios from '../servicios/usuarios.js';
import {
    conGuardado,
    exponerManejadores,
    iniciarSincronizacion,
    registrarServiceWorker,
    restablecerDatosDemostracion,
    vincularDatosCompartidos,
} from './comun.js';
import {
    activarResaltadoCamposObligatorios,
    descargarInforme,
    marcarCamposInvalidos,
    mensajeDeError,
    mostrarDialogo,
    renderizarInforme,
} from './componentes.js';

// RQNF-001: la tablet puede seguir trabajando sin conexión. Se inicia antes de
// leer ningún dato: si se quedó sin conexión, se recupera su vista local.
sinConexion.iniciarModoSinConexion({ dispositivo: 'planta' });

// RQNF-011: aplicación web progresiva, instalable y disponible sin red
registrarServiceWorker();

// Estado de la pantalla (no se comparte con otras pestañas). Los datos
// compartidos se añaden como propiedades de acceso con vincularDatosCompartidos.
const appState = vincularDatosCompartidos({
    currentScreen: 'login',
    previousScreen: 'panel-gerencia',
    activeRole: 'jefeMolino',
    pinBuffer: '',
    notificationsEnabled: true,
    selectedIncidentId: null,
    selectedDepositIndex: 0,
    currentExpedition: null,
    profile: {
        fullName: 'Noelia Morales',
        userName: 'noelia',
        email: `noelia@${COOPERATIVA.dominioCorreo}`,
        phone: '123-456-7890',
        pin: '2222',
        role: 'jefeMolino'
    },
    selectedProcesoCodigo: null,
    faseEditando: null
});


// Pinta todos los listados con los datos actuales del almacén
function renderTodo() {
    renderTolvas();
    renderAlertas();
    renderIncidencias();
    renderExpediciones();
    renderDepositos();
    renderRecepciones();
    renderAgricultores();
    renderStaffUsers();
    renderProcesos();
}

window.addEventListener('DOMContentLoaded', () => {
    // Los procesos y alertas de ejemplo ya vienen en los datos de demostración (src/datos/semilla.js)
    renderTodo();
    initSignatureCanvas();
    activarResaltadoCamposObligatorios(document);
    pintarEstadoConexion();
    if (!navigator.onLine) desconectar('red');
    navigateTo('login');
});

// Botón «Offline»: simula la caída del Wi-Fi de la planta (RQNF-001). Al
// reconectar, las operaciones pendientes se aplican y el contador vuelve a cero.
function toggleOfflineMode() {
    if (!sinConexion.estaSinConexion()) {
        desconectar('manual');
    } else {
        reconectar();
    }
}

let desconexionPorRed = false;

function desconectar(motivo) {
    if (sinConexion.estaSinConexion()) return;
    sinConexion.desconectar();
    desconexionPorRed = motivo === 'red';
    pintarEstadoConexion();
    showToast(motivo === 'red' ? 'Sin conexión: los registros se guardan en la tablet' : 'Modo Offline activo: guardado local en tablet');
}

function reconectar() {
    const { aplicadas, fallidas } = sinConexion.reconectar();
    desconexionPorRed = false;
    pintarEstadoConexion();
    refrescarPantalla();
    showToast(aplicadas.length
        ? `Conexión recuperada: ${aplicadas.length} registro(s) sincronizados`
        : 'Conexión Wi-Fi industrial restablecida');
    if (fallidas.length) {
        mostrarDialogo({
            contenedor: document.getElementById('phoneFrame'),
            titulo: `${fallidas.length} registro(s) no se han podido sincronizar`,
            parrafos: [
                ...fallidas.map(f => `${f.op.descripcion || f.op.operacion}: ${f.mensaje}`),
                'Los datos han cambiado mientras la tablet estaba sin conexión. Revíselos y vuelva a registrarlos si hace falta.'
            ],
            botones: [{ valor: 'ok', texto: 'Entendido', principal: true }]
        });
    }
}

// Botón y contador de pendientes según el estado de la conexión
function pintarEstadoConexion() {
    const sin = sinConexion.estaSinConexion();
    document.getElementById('offlineToggleBtn').className = sin
        ? 'flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-950/90 border border-amber-500/50 text-amber-300 text-[11px] font-semibold cursor-pointer transition'
        : 'flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 text-[11px] font-semibold cursor-pointer transition';
    document.getElementById('offlineDot').className = sin ? 'w-2 h-2 rounded-full bg-amber-400' : 'w-2 h-2 rounded-full bg-emerald-400';
    document.getElementById('offlineLabel').textContent = sin ? 'Offline (Local)' : 'Online';
    updateSyncBadge();
}

// Vuelve a pintar los listados y la pantalla abierta (tras sincronizar o deshacer cambios)
function refrescarPantalla() {
    renderTodo();
    const pantalla = appState.currentScreen;
    if (pantalla === 'proceso-detalle') renderProcesoDetalle();
    if (pantalla === 'proceso-lotes') renderLotesProceso();
    if (pantalla === 'trazabilidad') renderTrazabilidad();
    if (pantalla === 'detalle-incidencia' && incidencias.obtenerIncidencia(appState.selectedIncidentId)) openIncidentDetail(appState.selectedIncidentId);
}

// Ejecuta una operación de servicio: con conexión se aplica; sin conexión queda pendiente en la tablet
function operar(nombre, argumentos, descripcion) {
    const { aplicada, resultado } = sinConexion.ejecutar(nombre, argumentos, descripcion);
    if (!aplicada) updateSyncBadge();
    return { aplicada, resultado };
}

// Aviso al usuario tras una operación; sin conexión, indica que queda pendiente de sincronizar
function recordOperation(description, aplicada = true) {
    showToast(aplicada ? description : `${description} (pendiente de sincronizar)`);
}

function updateSyncBadge() {
    const badge = document.getElementById('syncQueueBadge');
    if (!badge) return;
    const pendientes = sinConexion.pendientes().length;
    badge.textContent = `${pendientes} pend.`;
    badge.classList.toggle('hidden', pendientes === 0);
}

		function updateBottomNav(screenId) {
    const sinBarra = ['splash', 'login', 'pin'];
    document.getElementById('bottomNav').classList.toggle('hidden', sinBarra.includes(screenId));

    // Marca en azul la sección en la que estás
    const activos = {
navAlertas: screenId === 'alertas',
navInicio: screenId.startsWith('panel-'),
navPerfil: screenId === 'perfil' || screenId === 'editar-perfil'
    };
    Object.entries(activos).forEach(([id, activo]) => {
const btn = document.getElementById(id);
const colorNormal = id === 'navInicio' ? 'text-black' : 'text-neutral-700';
btn.classList.toggle('text-[#1D74F5]', activo);
btn.classList.toggle(colorNormal, !activo);
    });
}

function navigateTo(screenId) {
    const sections = document.querySelectorAll('#screenViewport > section');
    sections.forEach(sec => sec.classList.add('hidden'));

    const target = document.getElementById(`screen-${screenId}`);
    if (target) {
        if (appState.currentScreen !== screenId) {
            appState.previousScreen = appState.currentScreen;
        }
        target.classList.remove('hidden');
        appState.currentScreen = screenId;
    }

    const flowSelect = document.getElementById('flowNavigator');
    if (flowSelect) flowSelect.value = screenId;

    const viewport = document.getElementById('screenViewport');
    if (viewport) viewport.scrollTop = 0;

    const statusBar = document.getElementById('statusBar');
    const phoneFrame = document.getElementById('phoneFrame');
    const homeIndicator = document.getElementById('homeIndicator');

    if (screenId === 'pin') {
        statusBar.className = 'w-full px-6 pt-3 pb-1.5 flex items-center justify-between text-[12px] font-semibold z-30 shrink-0 bg-[#E2FFF3] text-[#1A1A1A]';
        phoneFrame.style.backgroundColor = '#E2FFF3';
        homeIndicator.className = 'w-32 h-1 rounded-full bg-neutral-900/80';
    } else if (screenId.startsWith('panel-')) {
        statusBar.className = 'w-full px-6 pt-3 pb-1.5 flex items-center justify-between text-[12px] font-semibold z-30 shrink-0 bg-[#141414] text-white';
        phoneFrame.style.backgroundColor = '#141414';
        homeIndicator.className = 'w-32 h-1 rounded-full bg-white/80';
    } else if (screenId === 'perfil') {
        statusBar.className = 'w-full px-6 pt-3 pb-1.5 flex items-center justify-between text-[12px] font-semibold z-30 shrink-0 bg-[#EBF1F4] text-neutral-900';
        phoneFrame.style.backgroundColor = '#FFFFFF';
        homeIndicator.className = 'w-32 h-1 rounded-full bg-neutral-900/80';
    } else {
        statusBar.className = 'w-full px-6 pt-3 pb-1.5 flex items-center justify-between text-[12px] font-semibold z-30 shrink-0 bg-white text-neutral-900';
        phoneFrame.style.backgroundColor = '#FFFFFF';
        homeIndicator.className = 'w-32 h-1 rounded-full bg-neutral-900/80';
    }

    if (screenId === 'firma') {
        setTimeout(resizeSignatureCanvas, 40);
    }
			
			updateBottomNav(screenId);
}

function goBackFromTrazabilidad() {
    navigateTo(appState.trazabilidadVolver || 'depositos');
}

function goRoleDashboard() {
    if (appState.activeRole === 'operarioPatio' || appState.activeRole === 'jefePatio') {
        navigateTo('panel-patio');
    } else if (appState.activeRole === 'operarioMolino' || appState.activeRole === 'jefeMolino') {
        navigateTo('panel-molino');
    } else {
        navigateTo('panel-gerencia');
    }
}

function toggleDrawer(open) {
    const overlay = document.getElementById('drawerOverlay');
    const drawer = document.getElementById('navDrawer');
    const label = document.getElementById('drawerRoleLabel');
    if (label) label.textContent = appState.activeRole;

    if (open) {
        overlay.classList.remove('hidden');
        drawer.classList.remove('hidden');
    } else {
        overlay.classList.add('hidden');
        drawer.classList.add('hidden');
    }
}

function showToast(message) {
    const toast = document.getElementById('appToast');
    toast.textContent = message;
    toast.classList.remove('opacity-0', 'translate-y-2');
    clearTimeout(window._toastTimer);
    window._toastTimer = setTimeout(() => {
        toast.classList.add('opacity-0', 'translate-y-2');
    }, 2500);
}

function handleLogin(e) {
    e.preventDefault();
    appState.pinBuffer = '';
    updatePinDisplay();
    navigateTo('pin');
}

function logoutSession() {
    operar('usuarios.cerrarSesion', [appState.profile.userName], 'Cierre de sesión');
    renderStaffUsers();
    appState.pinBuffer = '';
    updatePinDisplay();
    navigateTo('login');
    showToast('Sesión cerrada');
}

function pressPin(key) {
    if (key === '*') {
        appState.pinBuffer = '';
        updatePinDisplay();
        return;
    }
    if (key === '#') {
        evaluatePin();
        return;
    }
    if (appState.pinBuffer.length < 4) {
        appState.pinBuffer += key;
        updatePinDisplay();
        if (appState.pinBuffer.length === 4) {
            setTimeout(conGuardado(evaluatePin), 160);
        }
    }
}

function quickPin(code) {
    appState.pinBuffer = code;
    updatePinDisplay();
    setTimeout(conGuardado(evaluatePin), 150);
}

function updatePinDisplay() {
    const display = document.getElementById('pinDisplay');
    if (display) display.textContent = appState.pinBuffer.length === 0 ? '****' : '*'.repeat(appState.pinBuffer.length);
}

function evaluatePin() {
    const code = appState.pinBuffer;
    appState.pinBuffer = '';
    updatePinDisplay();

    // RQNF-013: identificación con PIN; el usuario pasa a estar activo (y el anterior deja de estarlo)
    let usuario;
    try {
        usuario = usuarios.comprobarPin(code);
    } catch (error) {
        if (error instanceof ErrorNegocio && error.codigo === 'PIN_INCORRECTO') {
            showPinError();
            return;
        }
        throw error;
    }
    operar('usuarios.abrirSesion', [usuario.nombreUsuario, appState.profile.userName], `Identificación de ${usuario.nombreCompleto}`);
    setActiveRole(usuario.rol, usuario.nombreCompleto, usuario.nombreUsuario, usuario.email, usuario.numeroTelefono, usuario.pin);
    renderStaffUsers();
    renderAlertas();
    goRoleDashboard();
}

// Usuario identificado en la tablet: es quien registra los datos (RQF-012)
function usuarioActual() {
    return appState.profile.userName;
}

function showPinError() {
    const display = document.getElementById('pinDisplay');
    display.textContent = 'PIN incorrecto';
    display.classList.add('text-red-600', 'text-[18px]', 'tracking-normal');
    showToast('PIN incorrecto. Inténtelo de nuevo');

    clearTimeout(window._pinErrorTimer);
    window._pinErrorTimer = setTimeout(() => {
display.classList.remove('text-red-600', 'text-[18px]', 'tracking-normal');
updatePinDisplay();
    }, 1500);
}

function setActiveRole(rol, fullName, userName, email, phone, pinCode) {
    appState.activeRole = rol;
    appState.profile = { fullName, userName, email, phone, pin: pinCode, role: rol };

    document.getElementById('profileDisplayName').textContent = fullName;
    document.getElementById('profileDisplaySub').textContent = `${email} | +34 ${phone}`;
    document.getElementById('editFullName').value = fullName;
    document.getElementById('editUserName').value = userName;
    document.getElementById('editEmail').value = email;
    document.getElementById('editPhone').value = phone;
    document.getElementById('editRole').value = rol;
    document.getElementById('editPin').value = pinCode;

    // Solo el gerente puede cambiar el rol
    document.getElementById('editRole').disabled = rol !== 'gerente';

    if (rol === 'operarioPatio' || rol === 'jefePatio') {
document.getElementById('patioRoleBadge').textContent = rol;
    } else if (rol === 'operarioMolino' || rol === 'jefeMolino') {
document.getElementById('molinoRoleBadge').textContent = rol;
    }
}

function siguienteCodigoAgricultor() {
    const max = Math.max(0, ...appState.agricultores.map(a => parseInt(a.codigo.split('-')[1], 10)));
    return `AGR-${String(max + 1).padStart(3, '0')}`;
}

function renderAgricultores(seleccionado = '') {
    const select = document.getElementById('recAgricultor');
    if (!select) return;
    select.innerHTML =
`<option value="" disabled ${seleccionado ? '' : 'selected'}>Seleccione un agricultor…</option>` +
appState.agricultores.map(a => {
    const valor = `${a.codigo} · ${a.nombre}`;
    return `<option value="${valor}" ${valor === seleccionado ? 'selected' : ''}>${valor}</option>`;
}).join('');
}

function agricultorSeleccionado() {
    const valor = document.getElementById('recAgricultor').value;
    return appState.agricultores.find(a => `${a.codigo} · ${a.nombre}` === valor);
}

// Agricultor 1 -- 1..* Parcela: la recepción procede de una de sus parcelas
function renderParcelas(seleccion = null) {
    const select = document.getElementById('recParcelaSel');
    const agr = agricultorSeleccionado();
    if (!agr) {
select.innerHTML = '<option value="" disabled selected>Elija primero un agricultor…</option>';
    } else {
select.innerHTML =
    `<option value="" disabled ${seleccion === null && agr.parcelas.length ? 'selected' : ''}>Seleccione una parcela…</option>` +
    agr.parcelas.map((p, i) => `<option value="${i}" ${seleccion === i ? 'selected' : ''}>Pol. ${p.poligono} · Parc. ${p.numeroParcela} (${p.municipio})</option>`).join('') +
    `<option value="nueva" ${!agr.parcelas.length ? 'selected' : ''}>+ Nueva parcela…</option>`;
    }
    cambiarParcelaRecepcion();
}

function cambiarParcelaRecepcion() {
    const nueva = document.getElementById('recParcelaSel').value === 'nueva';
    document.getElementById('recNuevaParcelaBox').classList.toggle('hidden', !nueva);
    ['recPoligono', 'recParcela', 'recMunicipio'].forEach(id => { document.getElementById(id).required = nueva; });
}

function toggleNuevoAgricultor(abrir) {
    const box = document.getElementById('nuevoAgricultorBox');
    const input = document.getElementById('nuevoAgrNombre');
    box.classList.toggle('hidden', !abrir);
    if (abrir) {
document.getElementById('nuevoAgrCodigo').textContent = siguienteCodigoAgricultor();
input.focus();
    } else {
input.value = '';
    }
}

function crearAgricultor() {
    const nombre = document.getElementById('nuevoAgrNombre').value.trim();
    if (!nombre) {
showToast('Introduzca el nombre del agricultor');
return;
    }
    if (appState.agricultores.some(a => a.nombre.toLowerCase() === nombre.toLowerCase())) {
showToast('Ese agricultor ya está registrado');
return;
    }

    const nuevo = { codigo: siguienteCodigoAgricultor(), nombre, parcelas: [] };
    appState.agricultores.push(nuevo);
    renderAgricultores(`${nuevo.codigo} · ${nuevo.nombre}`);
    renderParcelas();
    toggleNuevoAgricultor(false);
    recordOperation(`Agricultor ${nuevo.codigo} · ${nuevo.nombre} creado`);
}

function toggleTipoProduccion() {
    const esVuelo = document.getElementById('recCalidad').value === 'vuelo';
    document.getElementById('recTipoProduccionBox').classList.toggle('hidden', !esVuelo);
    document.getElementById('recTipoProduccion').required = esVuelo;
}

const CAMPOS_BLOQUEADOS_TOLVA = ['recKilos', 'recVariedad', 'recCalidad', 'recTipoProduccion', 'recMadurez'];

function formatoVale(n) {
    return `VAL-2026-${String(n).padStart(3, '0')}`;
}

function setModoFormRecepcion(idx) {
    const editando = idx !== null;
    const r = editando ? appState.recepciones[idx] : null;
    const bloqueada = editando && r.asignaciones.length > 0;

    document.getElementById('recEditIndex').value = editando ? String(idx) : '';
    document.getElementById('recFormTitle').textContent = editando ? 'Editar recepción' : 'Registro de recepción';
    document.getElementById('recFormSubtitle').textContent = editando ? 'Datos de la Recepción' : 'Nueva Recepción';
    document.getElementById('recSubmitBtn').textContent = editando ? 'GUARDAR CAMBIOS' : 'GUARDAR RECEPCIÓN';

    CAMPOS_BLOQUEADOS_TOLVA.forEach(id => { document.getElementById(id).disabled = bloqueada; });

    const aviso = document.getElementById('recBloqueoAviso');
    aviso.classList.toggle('hidden', !bloqueada);
    if (bloqueada) {
aviso.textContent = `Descargada en ${r.asignaciones.map(a => `${a.tolva} (lote ${a.lote})`).join(', ')}: los kg, la variedad, la calidad, la producción y la madurez no se pueden modificar.`;
    }
}

function limpiarFormRecepcion() {
    document.getElementById('formRecepcion').reset();
    renderAgricultores();
    renderParcelas();
    toggleNuevoAgricultor(false);
    setModoFormRecepcion(null);
    toggleTipoProduccion();
    document.getElementById('recValeBadge').textContent = formatoVale(appState.contadorVale);
}

function abrirNuevaRecepcion() {
    limpiarFormRecepcion();
    navigateTo('recepcion-descarga');
}

function salirFormRecepcion() {
    const editando = document.getElementById('recEditIndex').value !== '';
    if (editando) {
limpiarFormRecepcion();
navigateTo('listado-recepciones');
    } else {
goRoleDashboard();
    }
}

function editarRecepcion(idx) {
    const r = appState.recepciones[idx];
    limpiarFormRecepcion();

    renderAgricultores(r.agricultor);
    const agr = agricultorSeleccionado();
    const idxParcela = agr ? agr.parcelas.findIndex(p => p.poligono === r.poligono && p.numeroParcela === r.numeroParcela && p.municipio === r.municipio) : -1;
    renderParcelas(idxParcela >= 0 ? idxParcela : null);
    document.getElementById('recValeBadge').textContent = r.numVale;
    document.getElementById('recTransportista').value = r.transportista;
    document.getElementById('recDni').value = r.dni;
    document.getElementById('recFechaInicio').value = r.fechaInicio.replace(' ', 'T');
    document.getElementById('recFechaFin').value = r.fechaFin ? r.fechaFin.replace(' ', 'T') : '';
    document.getElementById('recKilos').value = r.kgAceituna;
    document.getElementById('recVariedad').value = r.variedad;
    document.getElementById('recCalidad').value = r.calidad;
    document.getElementById('recTipoProduccion').value = r.tipoProduccion || '';
    document.getElementById('recMadurez').value = r.madurez;
    document.getElementById('recAnalisisFecha').value = r.analisis?.fechaEnvioLaboratorio || '';
    document.getElementById('recAnalisisRend').value = r.analisis?.rendimiento ?? '';
    document.getElementById('recAnalisisAcidez').value = r.analisis?.acidez ?? '';

    toggleTipoProduccion();
    setModoFormRecepcion(idx);
    navigateTo('recepcion-descarga');
}

function submitRecepcion(e) {
    e.preventDefault();
    const fechaInicio = document.getElementById('recFechaInicio').value;
    const fechaFin = document.getElementById('recFechaFin').value;
    if (fechaFin && fechaFin < fechaInicio) {
showToast('La fecha de fin no puede ser anterior a la de inicio');
return;
    }

    const idxStr = document.getElementById('recEditIndex').value;
    const calidad = document.getElementById('recCalidad').value;
    const fechaEnvio = document.getElementById('recAnalisisFecha').value;
    const rendimiento = document.getElementById('recAnalisisRend').value;
    const acidez = document.getElementById('recAnalisisAcidez').value;

    // Análisis: noAnalizada -> enLaboratorio (se envía la muestra) -> analizada (rendimiento y acidez)
    if ((rendimiento || acidez) && !fechaEnvio) {
showToast('Indique primero la fecha de envío de la muestra al laboratorio');
return;
    }
    if (Boolean(rendimiento) !== Boolean(acidez)) {
showToast('El laboratorio da rendimiento y acidez juntos: rellene los dos');
return;
    }

    const agr = agricultorSeleccionado();
    let parcela;
    if (document.getElementById('recParcelaSel').value === 'nueva') {
parcela = {
    poligono: document.getElementById('recPoligono').value.trim(),
    numeroParcela: parseInt(document.getElementById('recParcela').value, 10),
    municipio: document.getElementById('recMunicipio').value.trim()
};
agr.parcelas.push(parcela);
    } else {
parcela = agr.parcelas[parseInt(document.getElementById('recParcelaSel').value, 10)];
    }

    const datos = {
agricultor: document.getElementById('recAgricultor').value,
poligono: parcela.poligono,
numeroParcela: parcela.numeroParcela,
municipio: parcela.municipio,
transportista: document.getElementById('recTransportista').value.trim(),
dni: document.getElementById('recDni').value.trim().toUpperCase(),
fechaInicio: fechaInicio.replace('T', ' '),
fechaFin: fechaFin ? fechaFin.replace('T', ' ') : null,
kgAceituna: parseInt(document.getElementById('recKilos').value, 10),
variedad: document.getElementById('recVariedad').value,
calidad,
tipoProduccion: calidad === 'vuelo' ? document.getElementById('recTipoProduccion').value : null,
madurez: document.getElementById('recMadurez').value,
analisis: (fechaEnvio || rendimiento || acidez) ? {
    fechaEnvioLaboratorio: fechaEnvio || null,
    rendimiento: rendimiento ? parseFloat(rendimiento) : null,
    acidez: acidez ? parseFloat(acidez) : null
} : null
    };

    if (idxStr !== '') {
const r = appState.recepciones[parseInt(idxStr, 10)];
Object.assign(r, datos);
recordOperation(`Recepción ${r.numVale} actualizada`);
    } else {
const rec = { numVale: formatoVale(appState.contadorVale), ...datos, asignaciones: [] };
appState.contadorVale++;
appState.recepciones.unshift(rec);
recordOperation(`Recepción ${rec.numVale} registrada. Pendiente de tolva`);
    }

    renderRecepciones();
    limpiarFormRecepcion();
    navigateTo('listado-recepciones');
}

function eliminarRecepcion(idx) {
    const r = appState.recepciones[idx];
    if (!confirm(`¿Eliminar la recepción ${r.numVale}? Esta acción no se puede deshacer.`)) return;

    r.asignaciones.forEach(a => {
const t = appState.tolvas.find(t => t.nombre === a.tolva);
const lote = appState.lotesTolva.find(l => l.codigo === a.lote);
if (lote) lote.kgAceituna = Math.max(0, lote.kgAceituna - a.kg);
if (t) {
    t.kg = Math.max(0, t.kg - a.kg);
    actualizarEstadoTolva(t);
}
    });
    renderTolvas();

    appState.recepciones.splice(idx, 1);
    renderRecepciones();
    recordOperation(`Recepción ${r.numVale} eliminada`);
}

function esTolvaCompatible(tolva, rec) {
    if (tolva.estado === 'Llena') return false;
    if (tolva.estado === 'Vacía') return true;
    if (tolva.mezcla) return false;
    // REGN-001: lote homogéneo en variedad, calidad y madurez, y nunca ecológico con API
    const eco = rec.tipoProduccion === 'ecologico';
    return tolva.variedad.toLowerCase() === ETIQUETAS[rec.variedad].toLowerCase()
&& tolva.calidad === rec.calidad
&& tolva.madurez === rec.madurez
&& tolva.ecologico === eco;
}

function kgPendientesRecepcion(r) {
    return r.kgAceituna - r.asignaciones.reduce((suma, a) => suma + a.kg, 0);
}

function estadoAnalisis(r) {
    if (!r.analisis || !r.analisis.fechaEnvioLaboratorio) return 'noAnalizada';
    if (r.analisis.rendimiento == null || r.analisis.acidez == null) return 'enLaboratorio';
    return 'analizada';
}

function renderRecepciones() {
    const container = document.getElementById('recepcionesListContainer');
    if (!container) return;

    const ordenadas = appState.recepciones
.map((r, idx) => ({ r, idx }))
.sort((a, b) => (kgPendientesRecepcion(b.r) > 0) - (kgPendientesRecepcion(a.r) > 0));

    const textoAnalisis = {
noAnalizada: ['bg-neutral-200 text-neutral-700', 'Sin analizar'],
enLaboratorio: ['bg-blue-100 text-blue-800', 'En laboratorio'],
analizada: ['bg-emerald-100 text-emerald-800', 'Analizada']
    };

    container.innerHTML = ordenadas.map(({ r, idx }) => {
const pendiente = kgPendientesRecepcion(r);
const produccion = r.tipoProduccion ? ` · ${ETIQUETAS[r.tipoProduccion]}` : '';
const analisis = estadoAnalisis(r);
const completada = r.fechaFin && analisis === 'analizada';

let detalleAnalisis = '';
if (analisis === 'enLaboratorio') detalleAnalisis = `Muestra enviada el ${r.analisis.fechaEnvioLaboratorio}`;
if (analisis === 'analizada') detalleAnalisis = `Rend. ${r.analisis.rendimiento}% · Acidez ${r.analisis.acidez}º`;

const sugerida = appState.tolvas.findIndex(t => esTolvaCompatible(t, r));
const opcionesTolva = appState.tolvas.map((t, tIdx) => {
    const desc = t.estado === 'Vacía' ? 'Vacía' : `${t.mezcla ? 'Mezcla' : t.variedad}${t.ecologico ? ' Eco' : ''} · libres ${(t.capacidad - t.kg).toLocaleString('es-ES')} kg`;
    return `<option value="${tIdx}" ${t.estado === 'Llena' ? 'disabled' : ''} ${tIdx === sugerida ? 'selected' : ''}>${t.nombre} · ${desc}</option>`;
}).join('');

return `
    <div class="m3-filled-box p-3 space-y-2">
        <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-mono font-bold text-[#49454F]">${r.numVale}</span>
            <div class="flex flex-wrap justify-end gap-1">
                ${completada ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-600 text-white">Completada</span>' : ''}
                <span class="text-[10px] font-bold px-2 py-0.5 rounded ${r.fechaFin ? 'bg-neutral-200 text-neutral-700' : 'bg-amber-100 text-amber-800'}">${r.fechaFin ? 'Descarga finalizada' : 'Descarga en curso'}</span>
                <span class="text-[10px] font-bold px-2 py-0.5 rounded ${textoAnalisis[analisis][0]}">${textoAnalisis[analisis][1]}</span>
            </div>
        </div>
        <p class="text-[13.5px] font-bold text-[#1F1E22]">${r.agricultor}</p>
        <p class="text-[11px] text-[#49454F] leading-snug">
            Pol. ${r.poligono} · Parc. ${r.numeroParcela} · ${r.municipio}<br>
            ${ETIQUETAS[r.variedad]} · ${ETIQUETAS[r.calidad]}${produccion} · ${ETIQUETAS[r.madurez]}<br>
            ${r.kgAceituna.toLocaleString('es-ES')} kg · ${r.transportista} (${r.dni})<br>
            Descarga: ${formatoFecha(r.fechaInicio)} → ${r.fechaFin ? formatoFecha(r.fechaFin) : 'en curso'}
            ${detalleAnalisis ? `<br>${detalleAnalisis}` : ''}
        </p>
        ${r.asignaciones.map(a => `<p class="text-[12px] font-bold text-emerald-800">${a.tolva} · Lote ${a.lote} · ${a.kg.toLocaleString('es-ES')} kg</p>`).join('')}
        ${pendiente > 0 ? `
            <p class="text-[11.5px] font-semibold text-amber-800">${r.asignaciones.length ? `Quedan ${pendiente.toLocaleString('es-ES')} kg: elija otra tolva` : 'Pendiente de tolva'}</p>
            <div class="flex items-center gap-2">
                <select id="recTolvaSel-${idx}" class="flex-1 min-h-[44px] bg-white border border-[#49454F] rounded px-2 text-[12px] font-medium text-[#1F1E22]">${opcionesTolva}</select>
                <button type="button" onclick="asignarTolvaRecepcion(${idx})" class="m3-filled-btn px-3 text-[11px]">Asignar</button>
            </div>` : ''}
        <div class="flex items-center justify-end gap-5 pt-1 border-t border-neutral-400/40">
            ${!r.fechaFin ? `<button type="button" onclick="finalizarDescarga(${idx})" class="min-h-[40px] text-[11px] font-bold uppercase text-neutral-900 underline underline-offset-2">Finalizar descarga</button>` : ''}
            <button type="button" onclick="editarRecepcion(${idx})" class="min-h-[40px] text-[11px] font-bold uppercase text-neutral-900 underline underline-offset-2">Editar</button>
            <button type="button" onclick="eliminarRecepcion(${idx})" class="min-h-[40px] text-[11px] font-bold uppercase text-red-700 underline underline-offset-2">Eliminar</button>
        </div>
    </div>
`;
    }).join('');
}

function finalizarDescarga(idx) {
    const r = appState.recepciones[idx];
    r.fechaFin = ahora();
    renderRecepciones();
    recordOperation(`Descarga de ${r.numVale} finalizada`);
}

// Una recepción puede repartirse en varias tolvas
function asignarTolvaRecepcion(idx) {
    const r = appState.recepciones[idx];
    const t = appState.tolvas[parseInt(document.getElementById(`recTolvaSel-${idx}`).value, 10)];
    const pendiente = kgPendientesRecepcion(r);

    if (!esTolvaCompatible(t, r)) {
showToast(`${t.nombre} no es compatible (variedad, calidad, madurez o ecológico/API). Elija una vacía o compatible`);
return;
    }

    // Si la tolva está vacía empieza un lote nuevo
    if (t.estado === 'Vacía') {
const lote = {
    codigo: `LT-${String(appState.contadorLoteTolva).padStart(3, '0')}`,
    tolva: t.nombre,
    orden: appState.lotesTolva.filter(l => l.tolva === t.nombre).length + 1,
    inicioLlenado: ahora(),
    finLlenado: null,
    kgAceituna: 0,
    ecologico: r.tipoProduccion === 'ecologico',
    observaciones: ''
};
appState.contadorLoteTolva++;
appState.lotesTolva.push(lote);
t.lote = lote.codigo;
t.variedad = ETIQUETAS[r.variedad];
t.calidad = r.calidad;
t.madurez = r.madurez;
t.ecologico = lote.ecologico;
    }

    const kg = Math.min(pendiente, t.capacidad - t.kg);
    const lote = appState.lotesTolva.find(l => l.codigo === t.lote);
    lote.kgAceituna += kg;
    lote.finLlenado = ahora();
    t.kg += kg;
    actualizarEstadoTolva(t);
    r.asignaciones.push({ tolva: t.nombre, lote: lote.codigo, kg });

    renderTolvas();
    renderRecepciones();
    recordOperation(kg < pendiente
? `${kg.toLocaleString('es-ES')} kg a ${t.nombre}. Quedan ${(pendiente - kg).toLocaleString('es-ES')} kg: elija otra tolva`
: `${r.numVale} descargada en ${t.nombre} (Lote ${lote.codigo})`);
}

function actualizarEstadoTolva(t) {
    if (t.kg <= 0) {
        t.kg = 0;
        t.estado = 'Vacía';
        t.lote = '-';
        t.variedad = '—';
        t.ecologico = false;
        t.mezcla = false;
        t.comentarioMezcla = '';
    } else if (t.kg >= t.capacidad) {
        t.estado = 'Llena';
    } else {
        t.estado = 'Parcialmente llena';
    }
}

function renderTolvas() {
    const container = document.getElementById('tolvasContainer');
    if (!container) return;
    container.innerHTML = appState.tolvas.map((t, idx) => {
        const pct = Math.round((t.kg / t.capacidad) * 100);
        const barColor = t.estado === 'Llena' ? 'bg-red-600' : t.estado === 'Parcialmente llena' ? 'bg-amber-500' : 'bg-neutral-300';
        const stateBadge = t.estado === 'Llena' ? 'bg-red-100 text-red-800' :
                           t.estado === 'Parcialmente llena' ? 'bg-amber-100 text-amber-800' : 'bg-neutral-200 text-neutral-700';

        let contenido = 'Sin contenido';
        if (t.estado !== 'Vacía') {
            contenido = t.mezcla
                ? `<span class="font-bold text-violet-800">Mezcla:</span> ${t.comentarioMezcla}`
                : `${t.variedad}${t.ecologico ? ' · Ecológico' : ''}`;
            contenido += ` · Lote ${t.lote}`;
        }

        return `
            <div class="m3-filled-box p-3 space-y-2">
                <div class="flex items-center justify-between gap-2">
                    <strong class="text-[14px] text-[#1F1E22]">${t.nombre}</strong>
                    <div class="flex items-center gap-1.5">
                        ${t.mezcla ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded bg-violet-100 text-violet-800">Mezcla</span>' : ''}
                        <span class="text-[10px] font-bold px-2 py-0.5 rounded ${stateBadge}">${t.estado}</span>
                    </div>
                </div>
                <p class="text-[11.5px] text-[#49454F]">${contenido}</p>
                <div class="w-full h-2 bg-white/90 rounded-full overflow-hidden">
                    <div class="h-full ${barColor} rounded-full" style="width: ${pct}%"></div>
                </div>
                <div class="flex items-center justify-between pt-0.5">
                    <span class="text-[12px] font-semibold text-[#1F1E22]">${t.kg.toLocaleString('es-ES')} / ${t.capacidad.toLocaleString('es-ES')} kg</span>
                    ${t.kg > 0 ? `<button type="button" onclick="abrirVaciadoTolva(${idx})" class="m3-filled-btn px-3 text-[11px]">Vaciar a molino</button>` : ''}
                </div>
            </div>
        `;
    }).join('');
}

function abrirVaciadoTolva(idx) {
    const t = appState.tolvas[idx];
    document.getElementById('formVaciado').reset();
    document.getElementById('vacTolvaIndex').value = String(idx);
    document.getElementById('vacTolvaNombre').textContent = t.nombre;
    document.getElementById('vacTolvaLote').textContent = t.lote;
    document.getElementById('vacTolvaInfo').textContent =
        `Contenido actual: ${t.kg.toLocaleString('es-ES')} kg · ${t.mezcla ? `Mezcla (${t.comentarioMezcla})` : t.variedad}`;
    document.getElementById('vacKilos').placeholder = `Máx. ${t.kg.toLocaleString('es-ES')}`;

    cambiarLineaVaciado();
    navigateTo('vaciado-tolva');
}

function lineasSeleccionadasVaciado() {
    const valor = document.getElementById('vacLinea').value;
    if (!valor) return [];
    return valor === 'AMBAS' ? ['LIN-1', 'LIN-2'] : [valor];
}

function cambiarLineaVaciado() {
    const ambas = document.getElementById('vacLinea').value === 'AMBAS';
    document.getElementById('vacKgUnaBox').classList.toggle('hidden', ambas);
    document.getElementById('vacKgDosBox').classList.toggle('hidden', !ambas);
    document.getElementById('vacKilos').required = !ambas;
    document.getElementById('vacKg1').required = ambas;
    document.getElementById('vacKg2').required = ambas;
    actualizarInfoProcesoVaciado();
}

function actualizarInfoProcesoVaciado() {
    const info = document.getElementById('vacProcesoInfo');
    info.innerHTML = lineasSeleccionadasVaciado().map(linea => {
        const p = procesoPendienteDeLinea(linea);
        return p
            ? `${nombreLinea(linea)}: se añade al proceso ${p.codigo}, que aún no ha empezado.`
            : `${nombreLinea(linea)}: se abre un proceso nuevo.`;
    }).join('<br>');
}
function submitVaciado(e) {
    e.preventDefault();
    const idxStr = document.getElementById('vacTolvaIndex').value;
    if (idxStr === '') {
        showToast('Seleccione una tolva desde «Estado de las tolvas»');
        return;
    }

    const t = appState.tolvas[parseInt(idxStr, 10)];
    const seleccion = document.getElementById('vacLinea').value;
    const inicio = document.getElementById('vacFechaInicio').value;
    const fin = document.getElementById('vacFechaFin').value;

    const repartos = seleccion === 'AMBAS'
        ? [['LIN-1', parseInt(document.getElementById('vacKg1').value, 10)],
           ['LIN-2', parseInt(document.getElementById('vacKg2').value, 10)]]
        : [[seleccion, parseInt(document.getElementById('vacKilos').value, 10)]];
    const total = repartos.reduce((suma, r) => suma + r[1], 0);

    if (fin < inicio) {
        showToast('La fecha de fin no puede ser anterior a la de inicio');
        return;
    }
    if (repartos.some(r => !(r[1] > 0))) {
        showToast('Indique los kg que van a cada línea');
        return;
    }
    if (total > t.kg) {
        showToast(`${t.nombre} solo contiene ${t.kg.toLocaleString('es-ES')} kg`);
        return;
    }

    const loteTolva = t.lote;
    const codigos = repartos.map(([linea, kg]) => {
        const proceso = procesoPendienteDeLinea(linea) || crearProceso(linea, inicio.replace('T', ' '));
        proceso.vaciados.push({
            tolva: t.nombre,
            lote: loteTolva,
            kg,
            fechaInicio: inicio.replace('T', ' '),
            fechaFin: fin.replace('T', ' ')
        });
        return proceso.codigo;
    });

    t.kg -= total;
    actualizarEstadoTolva(t);
    renderTolvas();
    renderRecepciones();
    renderProcesos();
    recordOperation(`Vaciado de ${t.nombre} registrado en ${codigos.join(' y ')}`);
    navigateTo('tolvas');
}

// Fases y consultas de procesos: las define el servicio de registro de la producción
const {
    FASES_PROCESO, FASES_CON_PARAMETROS, CENTRIFUGADOS_HORIZONTALES, LIMITE_TEMPERATURA_MASA,
    getFase, nombreFase, procesoQueOcupaFase, estadoProceso, estadoFase, ultimoParametro, procesoListoParaCerrar
} = produccion;
const getProceso = produccion.obtenerProceso;

function ahora() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function siguienteTurno(linea) {
    const turnos = appState.procesos.filter(p => p.linea === linea).map(p => p.turno);
    return turnos.length ? Math.max(...turnos) + 1 : 1;
}

function nombreLinea(codigo) {
    const linea = appState.lineas.find(l => l.codigo === codigo);
    return linea ? linea.nombre : codigo;
}

function procesoPendienteDeLinea(linea) {
    return appState.procesos.find(p => p.linea === linea && !p.fechaInicio && !p.fechaFin);
}

function crearProceso(linea) {
    const proceso = {
        codigo: `PROC-${String(appState.contadorProceso).padStart(3, '0')}`,
        linea,
        turno: siguienteTurno(linea),
        fechaInicio: null,
        fechaFin: null,
        vaciados: [],
        fases: FASES_PROCESO.map(f => ({ id: f.id, tipo: f.tipo, producto: f.producto, fechaInicio: null, fechaFin: null, parametros: [] })),
        alperujoOmitido: false,
        lotesAceite: [],
        lotesAlperujo: []
    };
    appState.contadorProceso++;
    appState.procesos.unshift(proceso);
    return proceso;
}

function claseEstadoProceso(estado) {
    if (estado === 'Finalizado') return 'bg-emerald-100 text-emerald-800';
    if (estado === 'En curso') return 'bg-amber-100 text-amber-800';
    return 'bg-neutral-200 text-neutral-700';
}

function textoFaseActual(p) {
    if (p.fechaFin) return 'Proceso finalizado';
    const conEstado = estado => p.fases.filter(f => estadoFase(p, f) === estado).map(nombreFase);
    const enCurso = conEstado('enCurso');
    if (enCurso.length) return 'Ahora: ' + enCurso.join(' + ');
    const disponibles = conEstado('disponible');
    if (disponibles.length) return 'Siguiente: ' + disponibles.join(' / ');
    const ocupadas = conEstado('ocupada');
    if (ocupadas.length) return 'Esperando a que quede libre: ' + ocupadas.join(' / ');
    return 'Listo para finalizar';
}

function renderProcesos() {
    const container = document.getElementById('procesosListContainer');
    if (!container) return;
    if (!appState.procesos.length) {
        container.innerHTML = '<p class="text-[12px] text-[#49454F]">No hay procesos registrados.</p>';
        return;
    }

    const ordenados = [...appState.procesos].sort((a, b) =>
        Boolean(a.fechaFin) - Boolean(b.fechaFin) || a.linea.localeCompare(b.linea) || a.turno - b.turno);            container.innerHTML = ordenados.map(p => {
        const estado = estadoProceso(p);
        const kgTotal = p.vaciados.reduce((suma, v) => suma + v.kg, 0);
        const tolvas = [...new Set(p.vaciados.map(v => v.tolva))].join(', ');
        return `
            <button onclick="abrirProceso('${p.codigo}')" class="w-full industrial-btn m3-filled-box p-3 text-left space-y-1 hover:bg-[#DFDAE4]">
                <div class="flex items-center justify-between gap-2">
                    <span class="text-[11px] font-mono font-bold text-[#49454F]">${p.codigo}</span>
                    <span class="text-[10px] font-bold px-2 py-0.5 rounded ${claseEstadoProceso(estado)}">${estado}</span>
                </div>
                <p class="text-[13.5px] font-bold text-[#1F1E22]">${nombreLinea(p.linea)} · Turno ${p.turno}</p>
                <p class="text-[11px] text-[#49454F]">${tolvas} · ${kgTotal.toLocaleString('es-ES')} kg de aceituna</p>
                <p class="text-[11px] font-semibold text-[#1F1E22]">${textoFaseActual(p)}</p>
            </button>
        `;
    }).join('');
}

function abrirProceso(codigo) {
    appState.selectedProcesoCodigo = codigo;
    renderProcesoDetalle();
    navigateTo('proceso-detalle');
}

function volverAProceso() {
    renderProcesoDetalle();
    navigateTo('proceso-detalle');
}


// Pasa '2026-11-13 08:40' a '13/11/2026 08:40'
function formatoFecha(fecha) {
    if (!fecha) return '';
    const [dia, hora] = fecha.split(' ');
    const [anyo, mes, d] = dia.split('-');
    return `${d}/${mes}/${anyo} ${hora}`;
}

function textoHorario(inicio, fin) {
    if (!inicio) return '';
    if (!fin) return `Empezó el ${formatoFecha(inicio)}`;
    const mismoDia = inicio.split(' ')[0] === fin.split(' ')[0];
    return `${formatoFecha(inicio)} → ${mismoDia ? fin.split(' ')[1] : formatoFecha(fin)}`;
}

function faltanParametros(fase) {
    if (fase.id === 'batido') return !ultimoParametro(fase, 'Temperatura');
    if (fase.id === 'centVertical') return !ultimoParametro(fase, 'Centrifugado') || !ultimoParametro(fase, 'Agua');
    if (CENTRIFUGADOS_HORIZONTALES.includes(fase.id)) return !ultimoParametro(fase, 'Centrifugado');
			return false;
}

function resumenParametros(fase) {
    if (fase.id === 'batido') {
        const talco = ultimoParametro(fase, 'Talco');
        const temp = ultimoParametro(fase, 'Temperatura');
        const textoTalco = talco ? (talco.anyadeDosis ? `${talco.cantidad} kg` : 'no') : '—';
        const textoTemp = temp ? `${temp.temperaturaMasa} ºC` : '—';
        const tempAlta = Boolean(temp) && produccion.prevalidarParametros([temp]);
        return `Talco: ${textoTalco} · Temperatura de la masa: ${tempAlta ? `<span class="font-bold text-red-700">${textoTemp}</span>` : textoTemp}`;
    }
    if (fase.id === 'centVertical') {
        const cent = ultimoParametro(fase, 'Centrifugado');
        const agua = ultimoParametro(fase, 'Agua');
        return `Velocidad: ${cent ? `${cent.velocidad} rpm` : '—'} · Agua: ${agua ? `${agua.cantidad} L a ${agua.temperatura} ºC` : '—'}`;
    }
			if (CENTRIFUGADOS_HORIZONTALES.includes(fase.id)) {
        const cent = ultimoParametro(fase, 'Centrifugado');
        return `Velocidad: ${cent ? `${cent.velocidad} rpm` : '—'}`;
    }
    return '';
}

function camposParametros(fase) {
    if (fase.id === 'batido') {
        const talco = ultimoParametro(fase, 'Talco');
        const temp = ultimoParametro(fase, 'Temperatura');
        const talcoValor = talco ? (talco.anyadeDosis ? 'si' : 'no') : '';
        const tempAlta = Boolean(temp) && produccion.prevalidarParametros([temp]);
        return `
            <div class="grid grid-cols-2 gap-2">
                <div class="bg-white rounded px-3 pt-2 pb-1.5 border-b border-[#49454F]">
                    <span class="block text-[10px] text-[#49454F]">¿Se añade talco?</span>
                    <select id="parTalco" onchange="document.getElementById('parTalcoCantidadBox').classList.toggle('hidden', this.value !== 'si')" class="m3-filled-input bg-transparent">
                        <option value="" ${talcoValor === '' ? 'selected' : ''}>Sin anotar</option>
                        <option value="si" ${talcoValor === 'si' ? 'selected' : ''}>Sí</option>
                        <option value="no" ${talcoValor === 'no' ? 'selected' : ''}>No</option>
                    </select>
                </div>
                <div id="parTalcoCantidadBox" class="${talcoValor === 'si' ? '' : 'hidden'} bg-white rounded px-3 pt-2 pb-1.5 border-b border-[#49454F]">
                    <span class="block text-[10px] text-[#49454F]">Talco (kg)</span>
                    <input type="number" step="0.1" id="parTalcoCantidad" value="${talco && talco.anyadeDosis ? talco.cantidad : ''}" placeholder="Ej.: 12" class="m3-filled-input">
                </div>
            </div>
            <div id="parTempBox" class="${clasesCajaTemperatura(tempAlta)} rounded px-3 pt-2 pb-1.5 border-b">
                <div class="flex items-center justify-between text-[10px] text-[#49454F]">
                    <span>Temperatura de la masa (ºC)</span>
                    <span class="font-bold text-neutral-800">Máximo ${LIMITE_TEMPERATURA_MASA} ºC</span>
                </div>
                <input type="number" step="0.1" id="parTempMasa" value="${temp ? temp.temperaturaMasa : ''}" placeholder="Ej.: 25.8" oninput="prevalidarTemperatura()" class="m3-filled-input ${tempAlta ? 'text-red-700 font-bold' : ''}">
                <p id="parTempAviso" class="${tempAlta ? '' : 'hidden'} text-[11px] font-semibold text-red-700 pt-1">Supera ${LIMITE_TEMPERATURA_MASA} ºC: al guardar se registrará una incidencia crítica.</p>
            </div>
        `;
    }
    if (fase.id === 'centVertical') {
        const cent = ultimoParametro(fase, 'Centrifugado');
        const agua = ultimoParametro(fase, 'Agua');
        return `
            <div class="bg-white rounded px-3 pt-2 pb-1.5 border-b border-[#49454F]">
                <span class="block text-[10px] text-[#49454F]">Velocidad de centrifugado (rpm)</span>
                <input type="number" id="parVelocidad" value="${cent ? cent.velocidad : ''}" placeholder="Ej.: 3150" class="m3-filled-input">
            </div>
            <div class="grid grid-cols-2 gap-2">
                <div class="bg-white rounded px-3 pt-2 pb-1.5 border-b border-[#49454F]">
                    <span class="block text-[10px] text-[#49454F]">Agua añadida (L)</span>
                    <input type="number" step="0.1" id="parAguaCantidad" value="${agua ? agua.cantidad : ''}" placeholder="Ej.: 140" class="m3-filled-input">
                </div>
                <div class="bg-white rounded px-3 pt-2 pb-1.5 border-b border-[#49454F]">
                    <span class="block text-[10px] text-[#49454F]">Temp. del agua (ºC)</span>
                    <input type="number" step="0.1" id="parAguaTemp" value="${agua ? agua.temperatura : ''}" placeholder="Ej.: 24" class="m3-filled-input">
                </div>
            </div>
        `;
    }
			if (CENTRIFUGADOS_HORIZONTALES.includes(fase.id)) {
        const cent = ultimoParametro(fase, 'Centrifugado');
        return `
            <div class="bg-white rounded px-3 pt-2 pb-1.5 border-b border-[#49454F]">
                <span class="block text-[10px] text-[#49454F]">Velocidad de centrifugado (rpm)</span>
                <input type="number" id="parVelocidad" value="${cent ? cent.velocidad : ''}" placeholder="Ej.: 3500" class="m3-filled-input">
            </div>
        `;
    }
    return '';
		}


function renderFilaFase(p, fase) {
    const estado = estadoFase(p, fase);
    const ocupante = estado === 'ocupada' ? procesoQueOcupaFase(p, fase.id) : null;
    const estilos = {
        finalizada: ['bg-emerald-100 text-emerald-800', 'Terminada'],
        enCurso:    ['bg-amber-100 text-amber-800', 'En proceso'],
        disponible: ['bg-blue-100 text-blue-800', 'Se puede empezar'],
        ocupada:    ['bg-orange-100 text-orange-800', `Ocupada por ${ocupante ? ocupante.codigo : ''}`],
        bloqueada:  ['bg-neutral-200 text-neutral-600', 'Quedan fases pendientes'],
        omitida:    ['bg-neutral-200 text-neutral-500', 'No se produce']
    };
    const [badgeClase, badgeTexto] = estilos[estado];
    const horario = textoHorario(fase.fechaInicio, fase.fechaFin);
    const tieneParametros = FASES_CON_PARAMETROS.includes(fase.id);

    let parametros = '';
    if (tieneParametros && estado === 'enCurso') {
        const clave = `${p.codigo}|${fase.id}`;
        const editando = appState.faseEditando === clave || faltanParametros(fase);
        const temp = ultimoParametro(fase, 'Temperatura');
        const avisoTemp = temp && temp.requiereModificacion
            ? '<p class="text-[11.5px] font-semibold text-red-700">Supera 27 ºC: se ha registrado una incidencia. Regule la temperatura y corrija el dato.</p>'
            : '';

        if (editando) {
            parametros = `
                <div class="space-y-2 pt-1">
                    ${avisoTemp}
                    ${camposParametros(fase)}
                    <div class="flex justify-end gap-2">
                        ${appState.faseEditando === clave ? '<button type="button" onclick="cancelarEdicionParametros()" class="text-[11px] font-bold uppercase underline underline-offset-2 text-neutral-700 px-2">Cancelar</button>' : ''}
                        <button type="button" onclick="guardarParametros('${p.codigo}', '${fase.id}')" class="m3-filled-btn px-5 text-[12px]">Guardar</button>
                    </div>
                </div>
            `;
        } else {
            parametros = `
                <div class="flex items-center justify-between gap-2 pt-1">
                    <p class="text-[11.5px] text-[#1F1E22]">${resumenParametros(fase)}</p>
                    <button type="button" onclick="editarParametros('${p.codigo}', '${fase.id}')" class="text-[11px] font-bold uppercase underline underline-offset-2 text-neutral-900 shrink-0">Editar</button>
                </div>
                ${avisoTemp}
            `;
        }
    } else if (tieneParametros && estado === 'finalizada') {
        parametros = `<p class="text-[11.5px] text-[#1F1E22]">${resumenParametros(fase)}</p>`;
    }

    let boton = '';
    if (estado === 'disponible') {
        boton = `<button type="button" onclick="iniciarFase('${p.codigo}', '${fase.id}')" class="m3-filled-btn px-5 text-[12px]">Empezar</button>`;
    } else if (estado === 'enCurso') {
        boton = `<button type="button" onclick="finalizarFase('${p.codigo}', '${fase.id}')" class="m3-filled-btn px-5 text-[12px]">Terminar</button>`;
    }

    return `
        <div class="m3-filled-box p-3 space-y-2 ${estado === 'bloqueada' || estado === 'omitida' ? 'opacity-60' : ''}">
            <div class="flex items-start justify-between gap-2">
                <div>
                    <p class="text-[14px] font-bold text-[#1F1E22]">${ETIQUETAS[fase.tipo]}</p>
                    <p class="text-[11px] text-[#49454F]">${ETIQUETAS[fase.producto]}</p>
                </div>
                <span class="text-[10px] font-bold px-2 py-0.5 rounded whitespace-nowrap ${badgeClase}">${badgeTexto}</span>
            </div>
            ${horario ? `<p class="text-[12px] text-[#1F1E22]">${horario}</p>` : ''}
            ${parametros}
            ${boton ? `<div class="flex justify-end">${boton}</div>` : ''}
        </div>
    `;
}

function renderProcesoDetalle() {
    const container = document.getElementById('procesoDetalleContainer');
    if (!container) return;
    const p = getProceso(appState.selectedProcesoCodigo);
    if (!p) {
        document.getElementById('procDetalleTitulo').textContent = 'Proceso de molturación';
        container.innerHTML = '<p class="text-[12px] text-[#49454F] text-center">Seleccione un proceso desde «Procesos de molturación».</p>';
        return;
    }

    document.getElementById('procDetalleTitulo').textContent = p.codigo;
    const estado = estadoProceso(p);
    const filas = ids => ids.map(id => renderFilaFase(p, getFase(p, id))).join('');
    const vaciados = p.vaciados.map(v => `<li>• ${v.tolva} · ${v.kg.toLocaleString('es-ES')} kg</li>`).join('');
    const puedeOmitir = !p.fechaFin && !p.alperujoOmitido && !getFase(p, 'batidoAlperujo').fechaInicio;

    container.innerHTML = `
        <div class="bg-[#F9F9F9] rounded-[14px] p-4 space-y-2">
            <div class="flex items-center justify-between gap-2">
                <h2 class="text-[15px] font-bold text-black">${nombreLinea(p.linea)} · Turno ${p.turno}</h2>
                <span class="text-[10px] font-bold px-2 py-0.5 rounded ${claseEstadoProceso(estado)}">${estado}</span>
            </div>
            <p class="text-[12px] text-[#1F1E22]">Inicio: ${p.fechaInicio ? formatoFecha(p.fechaInicio) : 'sin empezar'}${p.fechaFin ? ` · Fin: ${formatoFecha(p.fechaFin)}` : ''}</p>
            <ul class="space-y-0.5 text-[12px] text-[#1F1E22]">${vaciados}</ul>
        </div>

        <div class="bg-[#F9F9F9] rounded-[14px] p-4 space-y-3">
            ${filas(['molienda', 'batido', 'centHorMasa'])}

            <h3 class="text-[11px] font-bold uppercase tracking-wide text-[#49454F] pt-1">Aceite</h3>
            ${filas(['centVertical', 'decantacion'])}

            <div class="flex items-center justify-between pt-1">
                <h3 class="text-[11px] font-bold uppercase tracking-wide text-[#49454F]">Alperujo</h3>
                ${puedeOmitir ? `<button type="button" onclick="omitirRamaAlperujo('${p.codigo}')" class="text-[11px] font-bold uppercase underline underline-offset-2 text-neutral-900">No se hace</button>` : ''}
            </div>
            ${filas(['batidoAlperujo', 'centHorAlperujo'])}
        </div>

        <div class="flex flex-col items-center gap-3 pt-1">
            <button type="button" onclick="abrirLotesProceso()" class="m3-filled-btn px-6 py-3 text-center leading-tight">
                ALMACENAR ACEITE Y ALPERUJO
            </button>
            ${!p.fechaFin ? `<button type="button" onclick="finalizarProceso('${p.codigo}')" class="m3-filled-btn px-6 py-3">FINALIZAR PROCESO</button>` : ''}
        </div>
    `;
}

function refrescarProceso() {
    renderProcesoDetalle();
    renderProcesos();
}

function iniciarFase(codigo, id) {
    try {
        const { aplicada, resultado: fase } = operar('registroProduccion.iniciarFase', [codigo, id, usuarioActual()], `${codigo}: empezar fase`);
        refrescarProceso();
        recordOperation(`${codigo}: empieza ${nombreFase(fase)}`, aplicada);
    } catch (error) {
        showToast(mensajeDeError(error));
    }
}

function finalizarFase(codigo, id) {
    try {
        const { aplicada, resultado: fase } = operar('registroProduccion.finalizarFase', [codigo, id, usuarioActual()], `${codigo}: terminar fase`);
        refrescarProceso();
        recordOperation(`${codigo}: termina ${nombreFase(fase)}`, aplicada);
    } catch (error) {
        showToast(mensajeDeError(error));
    }
}

function omitirRamaAlperujo(codigo) {
    try {
        const { aplicada } = operar('registroProduccion.omitirRamaAlperujo', [codigo, usuarioActual()], `${codigo}: sin repaso de alperujo`);
        refrescarProceso();
        recordOperation(`${codigo}: sin repaso de alperujo`, aplicada);
    } catch (error) {
        showToast(mensajeDeError(error));
    }
}

function editarParametros(codigo, faseId) {
    appState.faseEditando = `${codigo}|${faseId}`;
    renderProcesoDetalle();
}

function cancelarEdicionParametros() {
    appState.faseEditando = null;
    renderProcesoDetalle();
}



// Lee del formulario de la fase las mediciones que se han rellenado
function leerParametrosFormulario(faseId) {
    const numero = id => parseFloat(document.getElementById(id).value);
    const parametros = [];
    if (faseId === 'batido') {
        const talco = document.getElementById('parTalco').value;
        if (talco) parametros.push({ tipo: 'Talco', anyadeDosis: talco === 'si', cantidad: talco === 'si' ? numero('parTalcoCantidad') : 0 });
        const temperaturaMasa = numero('parTempMasa');
        if (!isNaN(temperaturaMasa)) parametros.push({ tipo: 'Temperatura', temperaturaMasa });
    }
    if (faseId === 'centVertical' || CENTRIFUGADOS_HORIZONTALES.includes(faseId)) {
        const velocidad = parseInt(document.getElementById('parVelocidad').value, 10);
        if (!isNaN(velocidad)) parametros.push({ tipo: 'Centrifugado', velocidad });
    }
    if (faseId === 'centVertical') {
        const cantidad = numero('parAguaCantidad');
        const temperatura = numero('parAguaTemp');
        if (!isNaN(cantidad) || !isNaN(temperatura)) parametros.push({ tipo: 'Agua', cantidad, temperatura });
    }
    return parametros;
}

// OPSIS-002: al escribir la temperatura se resalta en rojo si supera 27 ºC (REGN-004)
function prevalidarTemperatura() {
    const input = document.getElementById('parTempMasa');
    const valor = parseFloat(input.value);
    const alta = !isNaN(valor) && produccion.prevalidarParametros([{ tipo: 'Temperatura', temperaturaMasa: valor }]);
    document.getElementById('parTempBox').className = `${clasesCajaTemperatura(alta)} rounded px-3 pt-2 pb-1.5 border-b`;
    input.classList.toggle('text-red-700', alta);
    input.classList.toggle('font-bold', alta);
    document.getElementById('parTempAviso').classList.toggle('hidden', !alta);
}

function clasesCajaTemperatura(alta) {
    return alta ? 'bg-red-50 border-red-600' : 'bg-white border-[#49454F]';
}

// OPSIS-003: guarda los parámetros; si la temperatura supera 27 ºC el servicio registra la incidencia automática
function guardarParametros(codigo, faseId) {
    try {
        const { aplicada, resultado } = operar('registroProduccion.guardarParametros',
            [leerParametrosFormulario(faseId), codigo, usuarioActual(), faseId], `Parámetros de ${codigo}`);
        const { guardados, incidencia } = resultado;
        appState.faseEditando = null;
        refrescarProceso();
        if (incidencia) {
            renderIncidencias();
            renderAlertas();
            const temp = guardados.find(p => p.tipo === 'Temperatura');
            recordOperation(aplicada
                ? `Temperatura ${temp.temperaturaMasa} ºC supera ${LIMITE_TEMPERATURA_MASA} ºC: incidencia ${incidencia.id} registrada`
                : `Registro guardado localmente. Temperatura ${temp.temperaturaMasa} ºC supera ${LIMITE_TEMPERATURA_MASA} ºC: incidencia anotada en la tablet`, aplicada);
        } else if (!aplicada) {
            recordOperation('Registro guardado localmente', false);
        } else {
            recordOperation(guardados.length ? 'Parámetros guardados' : 'Sin cambios en los parámetros');
        }
    } catch (error) {
        showToast(mensajeDeError(error));
    }
}



function abrirLotesProceso() {
    renderLotesProceso();
    navigateTo('proceso-lotes');
}

function renderLotesProceso() {
    const container = document.getElementById('lotesContainer');
    if (!container) return;
    const p = getProceso(appState.selectedProcesoCodigo);
    if (!p) {
        container.innerHTML = '<p class="text-[12px] text-[#49454F] text-center">Abra un proceso desde «Procesos de molturación».</p>';
        return;
    }

    const listaAceite = p.lotesAceite.length
        ? p.lotesAceite.map(l => `<li class="m3-filled-box px-3 py-2 flex justify-between"><span class="font-mono font-bold">${l.codigo}</span><span>${l.litros.toLocaleString('es-ES')} L → ${l.deposito}</span></li>`).join('')
        : '<li class="text-[#49454F]">Todavía no se ha almacenado aceite.</li>';
    const listaAlperujo = p.lotesAlperujo.length
        ? p.lotesAlperujo.map(l => `<li class="m3-filled-box px-3 py-2 flex justify-between"><span class="font-mono font-bold">${l.codigo}</span><span>${l.kg.toLocaleString('es-ES')} kg → ${l.deposito}</span></li>`).join('')
        : '<li class="text-[#49454F]">Todavía no se ha almacenado alperujo.</li>';

    let formAceite = '';
    if (!getFase(p, 'decantacion').fechaFin) {
        formAceite = '<p class="text-[11.5px] text-[#49454F]">Se podrá almacenar cuando termine la decantación.</p>';
    } else if (!p.fechaFin) {
        formAceite = `
            <div class="m3-filled-box px-3.5 pt-2.5 pb-2">
                <span class="block text-[10px] text-[#49454F]">Litros de aceite</span>
                <input type="number" id="loteAceiteLitros" min="1" placeholder="Ej.: 1800" class="m3-filled-input">
            </div>
            <div class="m3-filled-box px-3.5 pt-2.5 pb-2">
                <span class="block text-[10px] text-[#49454F]">Depósito de destino</span>
                <select id="loteAceiteDeposito" class="m3-filled-input bg-transparent">
                    ${appState.depositos.map((d, i) => `<option value="${i}">${d.codigo} · ${d.zona} (libres ${(d.capacidad - d.ocupacion).toLocaleString('es-ES')} L)</option>`).join('')}
                </select>
            </div>
            <div class="flex justify-center">
                <button type="button" onclick="anadirLoteAceite()" class="m3-filled-btn px-6">GUARDAR ACEITE</button>
            </div>
        `;
    }

    let formAlperujo = '';
    if (p.alperujoOmitido) {
        formAlperujo = '<p class="text-[11.5px] text-[#49454F]">En este proceso no se ha pasado el alperujo.</p>';
    } else if (!getFase(p, 'centHorAlperujo').fechaFin) {
        formAlperujo = '<p class="text-[11.5px] text-[#49454F]">Se podrá almacenar cuando termine el centrifugado del alperujo.</p>';
    } else if (!p.fechaFin) {
        formAlperujo = `
            <div class="m3-filled-box px-3.5 pt-2.5 pb-2">
                <span class="block text-[10px] text-[#49454F]">Kg de alperujo</span>
                <input type="number" id="loteAlperujoKg" min="1" placeholder="Ej.: 7000" class="m3-filled-input">
            </div>
            <div class="m3-filled-box px-3.5 pt-2.5 pb-2">
                <span class="block text-[10px] text-[#49454F]">Depósito de destino</span>
                <select id="loteAlperujoDeposito" class="m3-filled-input bg-transparent">
                    ${appState.depositosAlperujo.map((d, i) => `<option value="${i}">${d.nombre} (libres ${(d.capacidad - d.ocupacion).toLocaleString('es-ES')} kg)</option>`).join('')}
                </select>
            </div>
            <div class="flex justify-center">
                <button type="button" onclick="anadirLoteAlperujo()" class="m3-filled-btn px-6">GUARDAR ALPERUJO</button>
            </div>
        `;
    }

    container.innerHTML = `
        <p class="text-[12px] text-[#49454F] text-center">${p.codigo} · ${nombreLinea(p.linea)}</p>
        <div class="bg-[#F9F9F9] rounded-[14px] p-4 space-y-3">
            <h2 class="text-[14px] font-bold text-black">Aceite → depósito de bodega</h2>
            <ul class="space-y-2 text-[12px] text-[#1F1E22]">${listaAceite}</ul>
            ${formAceite}
        </div>
        <div class="bg-[#F9F9F9] rounded-[14px] p-4 space-y-3">
            <h2 class="text-[14px] font-bold text-black">Alperujo → depósito de alperujo</h2>
            <ul class="space-y-2 text-[12px] text-[#1F1E22]">${listaAlperujo}</ul>
            ${formAlperujo}
        </div>
    `;
}

function anadirLoteAceite() {
    const p = getProceso(appState.selectedProcesoCodigo);
    const litros = parseInt(document.getElementById('loteAceiteLitros').value, 10);
    const dep = appState.depositos[parseInt(document.getElementById('loteAceiteDeposito').value, 10)];
    try {
        const { aplicada, resultado: lote } = operar('registroProduccion.registrarLoteAceite', [p.codigo, litros, dep.codigo, usuarioActual()], `${p.codigo}: aceite a ${dep.codigo}`);
        renderDepositos();
        if (procesoListoParaCerrar(p)) {
            volverAProceso();
        } else {
            renderLotesProceso();
        }
        recordOperation(`Aceite guardado en ${dep.codigo} (lote ${lote.codigo})`, aplicada);
    } catch (error) {
        showToast(mensajeDeError(error));
    }
}

function anadirLoteAlperujo() {
    const p = getProceso(appState.selectedProcesoCodigo);
    const kg = parseInt(document.getElementById('loteAlperujoKg').value, 10);
    const dep = appState.depositosAlperujo[parseInt(document.getElementById('loteAlperujoDeposito').value, 10)];
    try {
        const { aplicada, resultado: lote } = operar('registroProduccion.registrarLoteAlperujo', [p.codigo, kg, dep.codigo, usuarioActual()], `${p.codigo}: alperujo a ${dep.nombre}`);
        if (procesoListoParaCerrar(p)) {
            volverAProceso();
        } else {
            renderLotesProceso();
        }
        recordOperation(`Alperujo guardado en ${dep.nombre} (lote ${lote.codigo})`, aplicada);
    } catch (error) {
        showToast(mensajeDeError(error));
    }
}

function finalizarProceso(codigo) {
    try {
        const { aplicada } = operar('registroProduccion.finalizarProceso', [codigo, usuarioActual()], `${codigo}: finalizar proceso`);
        refrescarProceso();
        recordOperation(`${codigo} finalizado`, aplicada);
    } catch (error) {
        showToast(mensajeDeError(error));
    }
}

function renderDepositos() {
    const container = document.getElementById('depositosListContainer');
    if (!container) return;
    const zonas = ['Bodega Vieja', 'Bodega Nueva'];
    container.innerHTML = zonas.map(zona => `
        <h3 class="text-[12px] font-bold uppercase tracking-wide text-[#49454F] pt-2 border-b border-neutral-300 pb-1">${zona}</h3>
        ${appState.depositos.map((dep, idx) => {
        if (dep.zona !== zona) return '';
        const pct = Math.round((dep.ocupacion / dep.capacidad) * 100);
        return `
            <div class="m3-filled-box p-3 space-y-1">
                <button onclick="openDepositDetail(${idx})" class="w-full min-h-[44px] text-left flex items-center justify-between">
                    <div>
                        <div class="flex items-center gap-2">
                            <strong class="text-[14px] text-[#1F1E22]">${dep.nombre} (${dep.codigo})</strong>
                        </div>
                        <span class="text-[11px] text-[#49454F] block mt-0.5">
                            ${dep.tipo} · ${dep.ecologico ? 'Ecológico' : 'API'}${dep.esMezcla ? ' · Mezcla' : ''} · ${dep.ocupacion.toLocaleString('es-ES')} / ${dep.capacidad.toLocaleString('es-ES')} L (${pct}%)
                        </span>
                        <span class="inline-block mt-1 text-[10px] font-bold px-2 py-0.5 rounded ${claseEstadoOcupacion(estadoDeposito(dep))}">${estadoDeposito(dep)}</span>
                    </div>
                    <span class="text-neutral-800 font-bold text-base">›</span>
                </button>
                <div class="flex justify-end border-t border-neutral-400/40 pt-1">
                    <button type="button" onclick="abrirTrazabilidad(${idx}, 'depositos')" class="min-h-[40px] text-[11px] font-bold uppercase underline underline-offset-2 text-neutral-900">Informe de trazabilidad</button>
                </div>
            </div>
        `;
    }).join('')}
    `).join('');
    rellenarSelectsTrasvase();
}

// EstadoOcupacion derivado de la capacidad ocupada
function estadoDeposito(dep) {
    if (dep.ocupacion <= 0) return 'Vacío';
    if (dep.ocupacion >= dep.capacidad) return 'Lleno';
    return 'Parcialmente lleno';
}

function claseEstadoOcupacion(estado) {
    if (estado === 'Lleno') return 'bg-red-100 text-red-800';
    if (estado === 'Vacío') return 'bg-neutral-200 text-neutral-700';
    return 'bg-amber-100 text-amber-800';
}

function openDepositDetail(idx) {
    appState.selectedDepositIndex = idx;
    const dep = appState.depositos[idx];
    document.getElementById('depDetailTitle').textContent = `${dep.nombre} (${dep.codigo})`;

    const card = document.getElementById('depDetailCard');
    card.innerHTML = `
        <div class="flex items-center justify-between">
            <h2 class="text-[14px] font-bold text-black">Ficha del Depósito</h2>
            <span class="font-mono text-[10.5px] font-bold px-2 py-0.5 bg-[#E7E3EA] rounded">${dep.codigoQR}</span>
        </div>
        <div class="space-y-2.5 text-[13px]">
            <div class="m3-filled-box px-3 py-2">
                <span class="block text-[10px] text-[#49454F]">Zona de Almacén y Tipo de Aceite</span>
                <strong class="text-[#1F1E22]">${dep.zona} · ${dep.tipo} (Acidez ${dep.acidez})</strong>
            </div>
            <div class="m3-filled-box px-3 py-2">
                <span class="block text-[10px] text-[#49454F]">Ocupación / Capacidad</span>
                <strong class="text-[#1F1E22]">${dep.ocupacion.toLocaleString('es-ES')} / ${dep.capacidad.toLocaleString('es-ES')} Litros · ${estadoDeposito(dep)}</strong>
            </div>
            <div class="m3-filled-box px-3 py-2">
                <span class="block text-[10px] text-[#49454F]">Tipo de producción y mezcla</span>
                <strong class="text-[#1F1E22]">${dep.ecologico ? 'Ecológico' : 'Producción integrada (API)'} · ${dep.esMezcla ? `Mezcla: ${dep.comentariosMezcla}` : 'Sin mezcla'}</strong>
            </div>
            <div class="m3-filled-box px-3 py-2">
                <span class="block text-[10px] text-[#49454F]">Lotes de Aceite Asociados</span>
                <ul class="mt-1 space-y-1 font-semibold text-[#1F1E22] text-[12px]">
                    ${dep.lotes.map(l => `<li>• ${l}</li>`).join('')}
                </ul>
            </div>
        </div>
    `;
    navigateTo('deposito-detalle');
}

function syncOleoestepaQR() {
    const dep = appState.depositos[appState.selectedDepositIndex];
    showToast(`Intranet Oleoestepa (${dep.codigoQR}): Certificado AOVE · Acidez ${dep.acidez}`);
}

function abrirTrazabilidad(idx, volver) {
    appState.trazabilidadDeposito = idx;
    appState.trazabilidadVolver = volver || 'depositos';
    renderTrazabilidad();
    navigateTo('trazabilidad');
}

// CU-003: el informe lo reúne el servicio de trazabilidad (OPSIS-022) a partir del código del depósito
function renderTrazabilidad() {
    const container = document.getElementById('trazabilidadContainer');
    if (!container) return;
    const dep = appState.depositos[appState.trazabilidadDeposito];
    if (!dep) {
        container.innerHTML = '<p class="text-[12px] text-[#49454F] text-center">Elija un depósito en «Estado de los depósitos» y pulse «Informe de trazabilidad».</p>';
        return;
    }
    try {
        const informe = trazabilidad.construirInforme(trazabilidad.obtenerTrazabilidad(dep.codigo));
        container.innerHTML = renderizarInforme(informe, {
            claseCabecera: 'bg-[#F9F9F9] rounded-[14px] p-4 space-y-1',
            claseSeccion: 'bg-[#F9F9F9] rounded-[14px] p-4 space-y-2.5',
            fechaGeneracion: ahora()
        });
    } catch (error) {
        container.innerHTML = `<p class="text-[12px] font-semibold text-red-700 text-center">${mensajeDeError(error)}</p>`;
    }
}

// OPSIS-023: genera el informe (con código QR si se pide) y lo descarga como archivo
async function exportarTrazabilidad() {
    const dep = appState.depositos[appState.trazabilidadDeposito];
    if (!dep) {
        showToast('Elija primero un depósito');
        return;
    }
    const respuesta = await mostrarDialogo({
        contenedor: document.getElementById('phoneFrame'),
        titulo: `Exportar el informe de ${dep.codigo}`,
        parrafos: ['Se descargará el informe de trazabilidad como documento HTML, listo para imprimir o guardar en PDF.'],
        casilla: { texto: 'Incluir código QR', marcada: false },
        botones: [{ valor: 'exportar', texto: 'Descargar informe', principal: true }]
    });
    if (!respuesta) return;
    try {
        const { aplicada, resultado } = operar('consultaTrazabilidad.generarInforme',
            [dep.codigo, { incluirQR: respuesta.casilla, nombreUsuario: usuarioActual() }], `Informe de ${dep.codigo}`);
        descargarInforme(resultado);
        recordOperation(`Informe de trazabilidad de ${dep.codigo} exportado${resultado.qr ? ' con código QR' : ''}`, aplicada);
    } catch (error) {
        showToast(mensajeDeError(error));
    }
}

function rellenarSelectsTrasvase() {
    ['trasvOrigen', 'trasvDestino'].forEach((id, n) => {
        const select = document.getElementById(id);
        const actual = select.value !== '' ? select.value : String(n);
        select.innerHTML = appState.depositos.map((d, i) =>
            `<option value="${i}">${d.codigo} · ${d.zona} · ${d.ocupacion.toLocaleString('es-ES')} L${d.ecologico ? ' · Eco' : ''}</option>`).join('');
        select.value = actual;
    });
}

function submitTrasvase(e) {
    e.preventDefault();
    const origIdx = parseInt(document.getElementById('trasvOrigen').value, 10);
    const destIdx = parseInt(document.getElementById('trasvDestino').value, 10);
    const cant = parseInt(document.getElementById('trasvCantidad').value || '0', 10);
    const mezcla = document.getElementById('trasvMezcla').checked;
    const comentario = document.getElementById('trasvComentario').value.trim();
    const orig = appState.depositos[origIdx];
    const dest = appState.depositos[destIdx];

    // REGN-006: origen y destino distintos, sin superar el origen ni exceder el destino
    if (origIdx === destIdx) {
        showToast('Seleccione un depósito destino diferente al origen');
        return;
    }
    if (cant > orig.ocupacion) {
        showToast(`${orig.codigo} solo tiene ${orig.ocupacion.toLocaleString('es-ES')} L`);
        return;
    }
    if (dest.ocupacion + cant > dest.capacidad) {
        showToast(`En ${dest.codigo} solo caben ${(dest.capacidad - dest.ocupacion).toLocaleString('es-ES')} L más`);
        return;
    }
    // RN: no se trasvasa ecológico a API ni al revés
    if (dest.ocupacion > 0 && dest.ecologico !== orig.ecologico) {
        showToast(`No se puede: ${orig.codigo} es ${orig.ecologico ? 'ecológico' : 'API'} y ${dest.codigo} es ${dest.ecologico ? 'ecológico' : 'API'}`);
        return;
    }

    // El trasvase genera un lote de aceite en el depósito de destino
    const lote = `LA-2026-${String(appState.contadorLoteAceite).padStart(3, '0')}`;
    appState.contadorLoteAceite++;
    const fecha = ahora();

    if (dest.ocupacion === 0) dest.ecologico = orig.ecologico;
    orig.ocupacion -= cant;
    dest.ocupacion += cant;
    dest.lotes.push(`Lote ${lote} (trasvase desde ${orig.codigo})`);
    if (mezcla) {
        dest.esMezcla = true;
        dest.comentariosMezcla = dest.comentariosMezcla ? `${dest.comentariosMezcla}; ${comentario}` : comentario;
    }
    if (orig.ocupacion === 0) {
        orig.lotes = [];
        orig.esMezcla = false;
        orig.comentariosMezcla = '';
    }
    appState.trasvases.unshift({ fechaHora: fecha, cantidad: cant, origen: orig.codigo, destino: dest.codigo, loteAceite: lote });
    dest.trasvasesRecibidos = dest.trasvasesRecibidos || [];
    dest.trasvasesRecibidos.push({ desde: orig.codigo, litros: cant, fecha, lote, comentario: mezcla ? comentario : '' });

    document.getElementById('formTrasvase').reset();
    renderDepositos();
    recordOperation(`Trasvase ${cant.toLocaleString('es-ES')} L (${orig.codigo} → ${dest.codigo}) · lote ${lote}`);
    navigateTo('depositos');
}

// /cantidadTotal: atributo derivado, suma de las extracciones
function cantidadTotal(exp) {
    return exp.extracciones.reduce((suma, x) => suma + x.cantidad, 0);
}

function textoExtracciones(exp) {
    return exp.extracciones.map(x => `${x.deposito} (${x.cantidad.toLocaleString('es-ES')} L)`).join(' + ');
}

function renderExpediciones() {
    const container = document.getElementById('expedicionesListContainer');
    if (!container) return;
    container.innerHTML = appState.expediciones.map((exp, idx) => {
        const badge = exp.estado === 'Enviada' ? 'bg-emerald-100 text-emerald-800' :
                      exp.estado === 'Firmada' ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800';
        const accion = exp.estado === 'Pendiente'
            ? `<button type="button" onclick="retomarExpedicion(${idx})" class="m3-filled-btn px-3 text-[11px] mt-1">Ir a firma</button>`
            : exp.estado === 'Firmada'
                ? `<button type="button" onclick="confirmarSalida(${idx})" class="m3-filled-btn px-3 text-[11px] mt-1">Confirmar salida</button>`
                : '';
        return `
            <div class="m3-filled-box p-3 space-y-0.5">
                <div class="flex items-center gap-2">
                    <span class="text-[11px] font-mono font-bold text-[#49454F]">${exp.code}</span>
                    <span class="text-[10px] font-bold px-2 py-0.5 rounded ${badge}">${exp.estado}</span>
                </div>
                <strong class="text-[13.5px] text-[#1F1E22] block pt-0.5">${cantidadTotal(exp).toLocaleString('es-ES')} L · ${exp.matricula}</strong>
                <p class="text-[11px] text-[#49454F]">Desde: ${textoExtracciones(exp)}</p>
                <p class="text-[11px] text-[#49454F]">Transportista: ${exp.transportista} (${exp.dni})</p>
                <p class="text-[11px] text-[#49454F]">Registrada por ${exp.registradaPor}${exp.fechaEnvio ? ` · Enviada el ${formatoFecha(exp.fechaEnvio)}` : ''}</p>
                ${accion ? `<div class="flex justify-end">${accion}</div>` : ''}
            </div>
        `;
    }).join('');
}

function mostrarPantallaFirma(exp) {
    document.getElementById('firmaExpCode').textContent = exp.code;
    document.getElementById('firmaTransportista').textContent = `${exp.transportista} · ${exp.dni}`;
    document.getElementById('firmaResumen').textContent = `${cantidadTotal(exp).toLocaleString('es-ES')} L · ${textoExtracciones(exp)} · ${exp.matricula}`;
    navigateTo('firma');
}

function retomarExpedicion(idx) {
    appState.currentExpedition = appState.expediciones[idx];
    mostrarPantallaFirma(appState.currentExpedition);
}

function abrirNuevaExpedicion() {
    appState.currentExpedition = null;
    document.getElementById('expChofer').value = '';
    document.getElementById('expDni').value = '';
    document.getElementById('expMatricula').value = '';
    document.getElementById('expExtraccionesContainer').innerHTML = '';
    anadirFilaExtraccion();
    navigateTo('registrar-expedicion');
}

// Una fila por depósito del que se extrae aceite (clase Extraccion)
function anadirFilaExtraccion() {
    const container = document.getElementById('expExtraccionesContainer');
    const opciones = appState.depositos.map((d, i) =>
        `<option value="${i}" ${d.ocupacion > 0 ? '' : 'disabled'}>${d.codigo} · ${d.ocupacion.toLocaleString('es-ES')} L</option>`).join('');
    const fila = document.createElement('div');
    fila.className = 'fila-extraccion flex items-center gap-2';
    fila.innerHTML = `
        <div class="m3-filled-box px-3 pt-2 pb-1.5 flex-1">
            <span class="block text-[10px] text-[#49454F]">Depósito</span>
            <select class="exp-dep m3-filled-input bg-transparent" required>
                <option value="" disabled selected>Seleccione…</option>
                ${opciones}
            </select>
        </div>
        <div class="m3-filled-box px-3 pt-2 pb-1.5 w-[110px]">
            <span class="block text-[10px] text-[#49454F]">Litros</span>
            <input type="number" min="1" required placeholder="Ej.: 2000" oninput="actualizarTotalExpedicion()" class="exp-cant m3-filled-input">
        </div>
        <button type="button" onclick="quitarFilaExtraccion(this)" aria-label="Quitar depósito" class="min-w-[40px] min-h-[44px] text-[18px] font-bold text-red-700">✕</button>
    `;
    container.appendChild(fila);
    actualizarTotalExpedicion();
}

function quitarFilaExtraccion(boton) {
    const filas = document.querySelectorAll('#expExtraccionesContainer .fila-extraccion');
    if (filas.length === 1) {
        showToast('La expedición debe salir de al menos un depósito');
        return;
    }
    boton.closest('.fila-extraccion').remove();
    actualizarTotalExpedicion();
}

function leerExtracciones() {
    return [...document.querySelectorAll('#expExtraccionesContainer .fila-extraccion')].map(fila => ({
        depIndex: fila.querySelector('.exp-dep').value,
        cantidad: parseInt(fila.querySelector('.exp-cant').value, 10) || 0
    }));
}

function actualizarTotalExpedicion() {
    const total = leerExtracciones().reduce((suma, x) => suma + x.cantidad, 0);
    document.getElementById('expTotal').textContent = `${total.toLocaleString('es-ES')} L`;
}

function submitExpedicionStep(e) {
    e.preventDefault();
    const filas = leerExtracciones();
    const usados = new Set();
    const extracciones = [];
    for (const f of filas) {
        const dep = appState.depositos[parseInt(f.depIndex, 10)];
        if (usados.has(dep.codigo)) {
            showToast(`${dep.codigo} está repetido: ponga sus litros en una sola fila`);
            return;
        }
        if (f.cantidad > dep.ocupacion) {
            showToast(`${dep.codigo} solo tiene ${dep.ocupacion.toLocaleString('es-ES')} L`);
            return;
        }
        usados.add(dep.codigo);
        extracciones.push({ deposito: dep.codigo, cantidad: f.cantidad });
    }

    const datos = {
        transportista: document.getElementById('expChofer').value.trim(),
        dni: document.getElementById('expDni').value.trim().toUpperCase(),
        matricula: document.getElementById('expMatricula').value.trim().toUpperCase(),
        extracciones
    };

    // Al registrarla queda pendiente de firma (si se vuelve atrás y se corrige, se actualiza la misma)
    let exp = appState.currentExpedition;
    if (exp && exp.estado === 'Pendiente') {
        Object.assign(exp, datos);
    } else {
        exp = {
            code: `EXP-2026-0${appState.expediciones.length + 2}`,
            ...datos,
            registradaPor: appState.profile.fullName,
            estado: 'Pendiente',
            fechaEnvio: null,
            firma: null,
            documento: null
        };
        appState.expediciones.unshift(exp);
        appState.currentExpedition = exp;
    }
    renderExpediciones();
    mostrarPantallaFirma(exp);
}

let sigCanvas, sigCtx, sigDrawing = false, sigHasStrokes = false;

function initSignatureCanvas() {
    sigCanvas = document.getElementById('signatureCanvas');
    if (!sigCanvas) return;
    sigCtx = sigCanvas.getContext('2d');

    sigCanvas.addEventListener('mousedown', (e) => {
        sigDrawing = true;
        sigHasStrokes = true;
        const pos = getCanvasPos(e);
        sigCtx.beginPath();
        sigCtx.moveTo(pos.x, pos.y);
    });
    sigCanvas.addEventListener('mousemove', (e) => {
        if (!sigDrawing) return;
        const pos = getCanvasPos(e);
        sigCtx.lineTo(pos.x, pos.y);
        sigCtx.stroke();
    });
    window.addEventListener('mouseup', () => { sigDrawing = false; });

    sigCanvas.addEventListener('touchstart', (e) => {
        e.preventDefault();
        sigDrawing = true;
        sigHasStrokes = true;
        const pos = getCanvasPos(e.touches[0]);
        sigCtx.beginPath();
        sigCtx.moveTo(pos.x, pos.y);
    }, { passive: false });
    sigCanvas.addEventListener('touchmove', (e) => {
        e.preventDefault();
        if (!sigDrawing) return;
        const pos = getCanvasPos(e.touches[0]);
        sigCtx.lineTo(pos.x, pos.y);
        sigCtx.stroke();
    }, { passive: false });
    sigCanvas.addEventListener('touchend', () => { sigDrawing = false; });
}

function getCanvasPos(evt) {
    const rect = sigCanvas.getBoundingClientRect();
    return { x: evt.clientX - rect.left, y: evt.clientY - rect.top };
}

function resizeSignatureCanvas() {
    if (!sigCanvas) return;
    const rect = sigCanvas.getBoundingClientRect();
    sigCanvas.width = rect.width || 280;
    sigCanvas.height = rect.height || 160;
    sigCtx.lineWidth = 2.4;
    sigCtx.lineCap = 'round';
    sigCtx.strokeStyle = '#1A1A1A';
    sigHasStrokes = false;
}

function clearSignatureCanvas() {
    if (!sigCtx || !sigCanvas) return;
    sigCtx.clearRect(0, 0, sigCanvas.width, sigCanvas.height);
    sigHasStrokes = false;
}

function confirmSignatureAndGenerateDoc() {
    const exp = appState.currentExpedition;
    if (!exp) {
        showToast('Registre primero la expedición');
        return;
    }
    if (!sigHasStrokes) {
        showToast('Falta la firma del transportista');
        return;
    }
    exp.estado = 'Firmada';
    exp.firma = sigCanvas.toDataURL('image/png');
    exp.documento = { numero: exp.code.replace('EXP', 'DOC'), fechaGeneracion: ahora() };
    renderExpediciones();

    document.getElementById('docCodeBadge').textContent = exp.documento.numero;
    document.getElementById('docFechaGeneracion').textContent = `Generado el ${formatoFecha(exp.documento.fechaGeneracion)}`;
    document.getElementById('docTransportista').textContent = `${exp.transportista} · ${exp.dni}`;
    document.getElementById('docMatricula').textContent = exp.matricula;
    document.getElementById('docDeposito').innerHTML = exp.extracciones.map(x => `${x.deposito}: ${x.cantidad.toLocaleString('es-ES')} L`).join('<br>');
    document.getElementById('docLitros').textContent = `${cantidadTotal(exp).toLocaleString('es-ES')} L`;
    document.getElementById('docChofer').textContent = exp.transportista;

    const sigImg = document.getElementById('docSignatureImg');
    sigImg.src = exp.firma;
    sigImg.classList.remove('hidden');
    document.getElementById('docSignatureFallback').classList.add('hidden');
    navigateTo('doc-expedicion');
}

// Firmada -> enviada: el transportista sale de la almazara
function enviarExpedicion(exp) {
    const falta = exp.extracciones.find(x => appState.depositos.find(d => d.codigo === x.deposito).ocupacion < x.cantidad);
    if (falta) {
        showToast(`${falta.deposito} ya no tiene ${falta.cantidad.toLocaleString('es-ES')} L`);
        return false;
    }
    // Se descuenta de cada depósito lo que se ha extraído
    exp.extracciones.forEach(x => {
        const dep = appState.depositos.find(d => d.codigo === x.deposito);
        dep.ocupacion -= x.cantidad;
        if (dep.ocupacion === 0) {
            dep.lotes = [];
            dep.esMezcla = false;
            dep.comentariosMezcla = '';
        }
    });
    exp.estado = 'Enviada';
    exp.fechaEnvio = ahora();
    renderDepositos();
    renderExpediciones();
    recordOperation(`Expedición ${exp.code} enviada (${cantidadTotal(exp).toLocaleString('es-ES')} L)`);
    return true;
}

function finishExpedicion() {
    const exp = appState.currentExpedition;
    if (!exp || exp.estado !== 'Firmada') {
        showToast('La expedición tiene que estar firmada antes de enviarla');
        return;
    }
    if (enviarExpedicion(exp)) {
        appState.currentExpedition = null;
        navigateTo('expediciones');
    }
}

function confirmarSalida(idx) {
    enviarExpedicion(appState.expediciones[idx]);
}

// OPSIS-017: recursos de la planta que se pueden elegir según la zona (como máximo uno)
function actualizarRecursoIncidencia() {
    const zona = document.getElementById('incZona').value;
    const box = document.getElementById('incRecursoBox');
    const select = document.getElementById('incRecurso');
    const label = document.getElementById('incRecursoLabel');
    const opciones = incidencias.obtenerDatosFormularioIncidencia().recursosPorZona[zona] ?? [];
    const etiquetas = { Tolva: 'Tolva afectada', 'Molturación': 'Línea / proceso afectado', 'Depósito': 'Depósito afectado' };
    if (etiquetas[zona]) label.textContent = etiquetas[zona];
    box.classList.toggle('hidden', opciones.length === 0);
    select.required = opciones.length > 0;
    select.innerHTML = '<option value="" disabled selected>Seleccione…</option>' +
        opciones.map(o => `<option value="${o.valor}">${o.texto}</option>`).join('');
}

function recursoIncidencia(inc) {
    if (inc.tolva) return inc.tolva;
    if (inc.proceso) return `${inc.proceso} · ${nombreLinea(inc.linea)}`;
    if (inc.linea) return nombreLinea(inc.linea);
    if (inc.deposito) return inc.deposito;
    return '—';
}

function leerFormularioIncidencia() {
    return {
        tipo: document.getElementById('incTipo').value,
        zona: document.getElementById('incZona').value,
        gravedad: document.getElementById('incGravedad').value,
        recurso: document.getElementById('incRecurso').value,
        descripcion: document.getElementById('incDesc').value,
        resuelta: document.getElementById('incResuelta').checked
    };
}

const CAMPOS_FORMULARIO_INCIDENCIA = { tipo: 'incTipo', zona: 'incZona', gravedad: 'incGravedad', recurso: 'incRecurso', descripcion: 'incDesc' };

// REGN-010: si el recurso ya tiene una incidencia abierta, se pregunta qué hacer
async function preguntarIncidenciaAbierta(abiertas) {
    const [masReciente] = abiertas;
    const lista = abiertas.map(i => `${i.id} · ${i.tipo} (${formatoFecha(i.fechaHoraIncidencia)})`).join(', ');
    const respuesta = await mostrarDialogo({
        contenedor: document.getElementById('phoneFrame'),
        titulo: `${incidencias.textoRecurso(masReciente)} ya tiene una incidencia abierta`,
        parrafos: [
            `Incidencia abierta: ${lista}.`,
            'Un recurso solo puede tener una incidencia abierta a la vez. ¿Quiere añadir estos datos a la incidencia abierta o cerrarla y registrar la nueva?'
        ],
        botones: [
            { valor: 'actualizar', texto: `Actualizar ${masReciente.id}`, principal: true },
            { valor: 'cerrar', texto: abiertas.length > 1 ? 'Cerrar las abiertas y registrar esta' : `Cerrar ${masReciente.id} y registrar esta` }
        ]
    });
    return respuesta ? respuesta.valor : null;
}

// CU-002: prepara el resumen (OPSIS-018), avisa si hay una incidencia abierta y registra (OPSIS-019)
async function submitIncidencia(e) {
    e.preventDefault();
    const form = e.target;
    const datos = leerFormularioIncidencia();
    try {
        const { incidenciasAbiertas } = incidencias.prepararResumenIncidencia(datos, usuarioActual());
        let mensaje;
        if (incidenciasAbiertas.length) {
            const decision = await preguntarIncidenciaAbierta(incidenciasAbiertas);
            if (!decision) return;
            if (decision === 'actualizar') {
                const { incidencia } = operar('gestionIncidencias.actualizarIncidencia', [incidenciasAbiertas[0].id, datos, usuarioActual()], `Actualizar ${incidenciasAbiertas[0].id}`).resultado;
                mensaje = `Incidencia ${incidencia.id} actualizada y alerta emitida`;
            } else {
                const { incidencia, cerradas } = operar('gestionIncidencias.registrarIncidencia', [datos, null, usuarioActual(), { cerrarAbiertas: true }], `Incidencia ${datos.tipo} en ${datos.zona}`).resultado;
                mensaje = `${cerradas.join(', ')} ${cerradas.length > 1 ? 'cerradas' : 'cerrada'}. Incidencia ${incidencia.id} registrada${incidencia.fechaHoraResolucion ? ' (resuelta)' : ''} y alerta emitida`;
            }
        } else {
            const { incidencia } = operar('gestionIncidencias.registrarIncidencia', [datos, null, usuarioActual()], `Incidencia ${datos.tipo} en ${datos.zona}`).resultado;
            mensaje = incidencia.fechaHoraResolucion
                ? `Incidencia ${incidencia.id} registrada (resuelta) y alerta emitida`
                : `Incidencia ${incidencia.id} registrada y alerta emitida`;
        }
        // CU-002 excepción 6: sin conexión la incidencia queda en la tablet hasta reconectar
        if (sinConexion.estaSinConexion()) mensaje = 'Incidencia guardada localmente';
        renderIncidencias();
        renderAlertas();
        form.reset();
        actualizarRecursoIncidencia();
        recordOperation(mensaje, !sinConexion.estaSinConexion());
        navigateTo('listado-incidencias');
    } catch (error) {
        if (error instanceof ErrorNegocio && error.detalles.campos) {
            marcarCamposInvalidos(error.detalles.campos.map(c => CAMPOS_FORMULARIO_INCIDENCIA[c]));
        }
        showToast(mensajeDeError(error));
    }
}

function renderIncidencias() {
    const container = document.getElementById('incidenciasListContainer');
    if (!container) return;
    container.innerHTML = appState.incidencias.map(inc => {
const resuelta = Boolean(inc.fechaHoraResolucion);
const badge = resuelta ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800';
const origenBadge = inc.origen === 'Automática' ? 'bg-violet-100 text-violet-800' : 'bg-neutral-200 text-neutral-800';
return `
    <button onclick="openIncidentDetail('${inc.id}')" class="w-full industrial-btn m3-filled-box p-3 text-left flex items-center justify-between gap-2 hover:bg-[#DFDAE4]">
        <div>
            <div class="flex items-center gap-2">
                <span class="text-[11px] font-mono font-bold text-[#49454F]">${inc.id}</span>
                <span class="text-[10px] font-bold px-2 py-0.5 rounded ${badge}">${resuelta ? 'Resuelta' : 'Abierta'}</span>
                <span class="text-[10px] font-bold px-2 py-0.5 rounded ${origenBadge}">${inc.origen}</span>
            </div>
            <p class="text-[14px] font-bold text-[#1F1E22] mt-1">${inc.tipo} · Zona: ${inc.zona}</p>
            <p class="text-[11px] text-[#49454F]">${formatoFecha(inc.fechaHoraIncidencia)} · ${recursoIncidencia(inc)}</p>
        </div>
        <span class="text-neutral-800 font-bold text-base">›</span>
    </button>
`;
    }).join('');
}

// La incidencia se elige por su código: si otra pestaña añade una, la selección no cambia
function openIncidentDetail(id) {
    const inc = incidencias.obtenerIncidencia(id);
    if (!inc) return;
    appState.selectedIncidentId = id;
    const resuelta = Boolean(inc.fechaHoraResolucion);
    const card = document.getElementById('detalleIncidenciaCard');
    const btn = document.getElementById('btnResolveIncident');

    card.innerHTML = `
        <div class="flex items-center justify-between border-b border-neutral-300 pb-2">
            <span class="font-mono text-xs font-bold text-neutral-700">${inc.id}</span>
            <span class="text-xs font-bold px-2.5 py-0.5 rounded bg-[#E7E3EA] text-[#1F1E22]">${resuelta ? 'Resuelta' : 'Abierta'}</span>
        </div>
        <div class="space-y-2.5 text-[13px]">
            <div class="m3-filled-box px-3 py-2">
                <span class="block text-[10px] text-[#49454F]">Tipo de Incidencia y Zona</span>
                <strong class="text-[#1F1E22]">${inc.tipo} · ${inc.zona}</strong>
            </div>
            <div class="m3-filled-box px-3 py-2">
                <span class="block text-[10px] text-[#49454F]">Recurso afectado</span>
                <strong class="text-[#1F1E22]">${recursoIncidencia(inc)}</strong>
            </div>
            <div class="m3-filled-box px-3 py-2">
                <span class="block text-[10px] text-[#49454F]">Fecha/Hora Incidencia y Resolución</span>
                <strong class="text-[#1F1E22]">Inicio: ${formatoFecha(inc.fechaHoraIncidencia)} · Fin: ${inc.fechaHoraResolucion ? formatoFecha(inc.fechaHoraResolucion) : 'Pendiente'}</strong>
            </div>
            <div class="m3-filled-box px-3 py-2">
                <span class="block text-[10px] text-[#49454F]">Descripción</span>
                <p class="text-[#1F1E22] mt-0.5">${inc.descripcion}</p>
            </div>
					<div class="m3-filled-box px-3 py-2">
    <span class="block text-[10px] text-[#49454F]">Origen de la Incidencia</span>
    <strong class="text-[#1F1E22]">${inc.origen === 'Automática' ? 'Automática' : `Manual (registrada por ${inc.autor})`}</strong>
</div>
        </div>
    `;
    // Una incidencia resuelta no se vuelve a abrir
    btn.classList.toggle('hidden', resuelta);
    navigateTo('detalle-incidencia');
}

function toggleIncidentResolved() {
    try {
        const { aplicada, resultado: inc } = operar('gestionIncidencias.cerrarIncidencia', [appState.selectedIncidentId, usuarioActual()], `Resolver ${appState.selectedIncidentId}`);
        renderIncidencias();
        openIncidentDetail(inc.id);
        recordOperation(`Incidencia ${inc.id} resuelta`, aplicada);
    } catch (error) {
        showToast(mensajeDeError(error));
    }
}

function renderAlertas() {
    const container = document.getElementById('alertasContainer');
    if (!container) return;
    const mias = incidencias.alertasDeUsuario(appState.profile.userName);
    if (!mias.length) {
container.innerHTML = '<p class="text-[12px] text-[#49454F]">No tiene alertas.</p>';
return;
    }
    container.innerHTML = mias.map(al => {
const badge = al.gravedad === 'critica' ? 'bg-red-100 text-red-800' :
              al.gravedad === 'media' ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800';
return `
    <div class="m3-filled-box p-3 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
            <strong class="text-[13.5px] text-[#1F1E22]">${al.title}</strong>
            <span class="text-[10px] font-bold px-2 py-0.5 rounded uppercase ${badge}">${al.gravedad}</span>
        </div>
        <p class="text-[12px] text-[#49454F] leading-snug">${al.detail}</p>
        <div class="pt-1">
            <span class="text-[10px] text-neutral-500">${formatoFecha(al.fechaHora)} · ${al.incidencia}</span>
        </div>
    </div>
`;
    }).join('');
}

function renderStaffUsers() {
    const container = document.getElementById('usuariosListContainer');
    if (!container) return;
    container.innerHTML = appState.staffUsers.map((u, idx) => {
const estadoBadge = u.activo
    ? '<span class="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>Activo</span>'
    : '<span class="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-neutral-200 text-neutral-600"><span class="w-1.5 h-1.5 rounded-full bg-neutral-400"></span>Inactivo</span>';
return `
    <button onclick="openUserForm(${idx})" class="w-full industrial-btn profile-input-box text-left flex items-center justify-between hover:border-blue-500">
        <div>
            <div class="flex items-center gap-2">
                <strong class="text-[13.5px] text-[#111827]">${u.nombreCompleto}</strong>
                ${estadoBadge}
            </div>
            <span class="text-[11px] text-[#6B7280]">${u.rol} · PIN: ${u.pin}</span>
        </div>
        <span class="text-[#0D6EFD] text-xs font-semibold">Editar</span>
    </button>
`;
    }).join('');
}

function openUserForm(idx) {
    const title = document.getElementById('userFormTitle');
    const idxInput = document.getElementById('staffEditIndex');

    if (idx === null || idx === undefined) {
        title.textContent = 'Crear Usuario';
        idxInput.value = '';
        document.getElementById('staffFullName').value = '';
        document.getElementById('staffUserName').value = '';
        document.getElementById('staffEmail').value = '';
        document.getElementById('staffPhone').value = '600-123-456';
        document.getElementById('staffPin').value = '';
        document.getElementById('staffRole').value = 'operarioPatio';
        document.getElementById('staffPassword').required = true;
        document.getElementById('staffPassword').placeholder = 'Contraseña inicial';
    } else {
        const u = appState.staffUsers[idx];
        title.textContent = 'Editar Usuario';
        idxInput.value = String(idx);
        document.getElementById('staffFullName').value = u.nombreCompleto;
        document.getElementById('staffUserName').value = u.nombreUsuario;
        document.getElementById('staffEmail').value = u.email;
        document.getElementById('staffPhone').value = u.numeroTelefono;
        document.getElementById('staffPin').value = u.pin;
        document.getElementById('staffRole').value = u.rol;
        document.getElementById('staffPassword').required = false;
        document.getElementById('staffPassword').placeholder = 'Dejar vacío para no cambiarla';
    }
    document.getElementById('staffPassword').value = '';
    navigateTo('crear-usuario');
}

function saveStaffUser(e) {
    e.preventDefault();
    const idxStr = document.getElementById('staffEditIndex').value;
    const userObj = {
nombreCompleto: document.getElementById('staffFullName').value.trim(),
nombreUsuario: document.getElementById('staffUserName').value.trim(),
email: document.getElementById('staffEmail').value.trim(),
numeroTelefono: document.getElementById('staffPhone').value.trim(),
pin: document.getElementById('staffPin').value.trim(),
rol: document.getElementById('staffRole').value,
contrasenya: document.getElementById('staffPassword').value || (idxStr === '' ? '' : appState.staffUsers[parseInt(idxStr, 10)].contrasenya),
activo: idxStr === '' ? false : appState.staffUsers[parseInt(idxStr, 10)].activo
    };

    if (idxStr === '') {
appState.staffUsers.push(userObj);
recordOperation('Usuario creado');
    } else {
appState.staffUsers[parseInt(idxStr, 10)] = userObj;
recordOperation('Usuario actualizado');
    }
    renderStaffUsers();
    navigateTo('usuarios');
}


function toggleNotifications() {
    appState.notificationsEnabled = !appState.notificationsEnabled;
    const el = document.getElementById('notifStatusText');
    el.textContent = appState.notificationsEnabled ? 'ACTIVADAS' : 'DESACTIVADAS';
    el.className = appState.notificationsEnabled ? 'text-[#1D74F5] font-bold text-[12px]' : 'text-neutral-400 font-bold text-[12px]';
    showToast(`Notificaciones ${appState.notificationsEnabled ? 'activadas' : 'desactivadas'}`);
}

function saveProfileChanges(e) {
    e.preventDefault();
    const name = document.getElementById('editFullName').value.trim();
    const userName = document.getElementById('editUserName').value.trim();
    const email = document.getElementById('editEmail').value.trim();
    const phone = document.getElementById('editPhone').value.trim();
    const pin = document.getElementById('editPin').value.trim();

    // Si no es gerente, se mantiene su rol actual
    const role = appState.activeRole === 'gerente'
? document.getElementById('editRole').value
: appState.activeRole;

    const user = appState.staffUsers.find(u => u.nombreUsuario === appState.profile.userName);

    if (!/^\d{4}$/.test(pin)) {
showToast('El PIN debe tener 4 dígitos');
return;
    }
    if (appState.staffUsers.some(u => u !== user && u.pin === pin)) {
showToast('Ese PIN no está disponible');
return;
    }

    if (user) {
Object.assign(user, { nombreCompleto: name, nombreUsuario: userName, email, numeroTelefono: phone, pin, rol: role });
renderStaffUsers();
    }

    setActiveRole(role, name, userName, email, phone, pin);
    recordOperation('Perfil actualizado');
    navigateTo('perfil');
}

// ---------------------------------------------------------------------------
// Datos compartidos: botón de restablecer y cambios hechos en otra pestaña
// ---------------------------------------------------------------------------

function restablecerDatosDemo() {
    restablecerDatosDemostracion();
}

// Conexión real del navegador: si se pierde la red, la tablet trabaja sin conexión y al volver sincroniza
window.addEventListener('offline', () => desconectar('red'));
window.addEventListener('online', () => {
    if (sinConexion.estaSinConexion() && desconexionPorRed) reconectar();
});
sinConexion.alCambiar(motivo => {
    if (motivo === 'cambiosDescartados') {
        refrescarPantalla();
        showToast('Esta acción todavía no se puede hacer sin conexión: no se ha guardado');
    }
});

iniciarSincronizacion({
    alCambiarFuera() {
        renderTodo();
        updateSyncBadge();
        showToast('Datos actualizados desde otra pestaña');
    }
});

// Los atributos onclick, onsubmit... del HTML llaman a estas funciones.
// Cada llamada guarda los datos en localStorage si han cambiado.
exponerManejadores({
    abrirLotesProceso, abrirNuevaExpedicion, abrirNuevaRecepcion, abrirProceso, abrirTrazabilidad,
    abrirVaciadoTolva, actualizarRecursoIncidencia, actualizarTotalExpedicion, anadirFilaExtraccion,
    anadirLoteAceite, anadirLoteAlperujo, asignarTolvaRecepcion, cambiarLineaVaciado,
    cambiarParcelaRecepcion, cancelarEdicionParametros, clearSignatureCanvas,
    confirmSignatureAndGenerateDoc, confirmarSalida, crearAgricultor, editarParametros, editarRecepcion,
    eliminarRecepcion, exportarTrazabilidad, finalizarDescarga, finalizarFase, finalizarProceso,
    finishExpedicion, goBackFromTrazabilidad, goRoleDashboard, guardarParametros, handleLogin,
    iniciarFase, logoutSession, navigateTo, omitirRamaAlperujo, openDepositDetail, openIncidentDetail,
    openUserForm, pressPin, prevalidarTemperatura, quickPin, quitarFilaExtraccion, renderParcelas, restablecerDatosDemo,
    retomarExpedicion, salirFormRecepcion, saveProfileChanges, saveStaffUser, showToast,
    submitExpedicionStep, submitIncidencia, submitRecepcion, submitTrasvase, submitVaciado,
    syncOleoestepaQR, toggleDrawer, toggleIncidentResolved, toggleNotifications, toggleNuevoAgricultor,
    toggleOfflineMode, toggleTipoProduccion, volverAProceso
});

// Dos botones del HTML leen appState.selectedDepositIndex
window.appState = appState;
