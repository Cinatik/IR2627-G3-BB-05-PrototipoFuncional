/**
 * Usuarios y control de acceso (DAS 2.2, capa de lógica de negocio).
 *
 * Identifica a cada usuario (PIN en la tablet, RQNF-013; usuario y contraseña
 * en la oficina), sabe quién está trabajando en la almazara (campo activo) y
 * decide qué puede hacer cada rol (RQNF-015).
 */
import { ErrorNegocio } from '../errores.js';
import { confirmarCambios, datos } from './nucleo.js';

export const ROLES = Object.freeze({
  operarioPatio: 'Operario de patio',
  jefePatio: 'Jefe de patio',
  operarioMolino: 'Operario de molino',
  jefeMolino: 'Jefe de molino',
  gerente: 'Gerente',
});

const TODOS = Object.keys(ROLES);
const MOLINO = ['operarioMolino', 'jefeMolino', 'gerente'];
const PATIO = ['operarioPatio', 'jefePatio', 'gerente'];
const GERENTE = ['gerente'];

/**
 * Qué roles pueden hacer cada acción. Los operarios solo registran datos de
 * su área y el gerente puede hacerlo todo (RQNF-015).
 */
const PERMISOS = Object.freeze({
  registrarParametros: { roles: MOLINO, texto: 'registrar parámetros del molino' },
  gestionarProceso: { roles: MOLINO, texto: 'gestionar los procesos de molturación' },
  registrarIncidencia: { roles: TODOS, texto: 'registrar incidencias' },
  consultarTrazabilidad: { roles: TODOS, texto: 'consultar la trazabilidad' },
  // Patio: recepciones, planificación y vaciado de tolvas (en el prototipo validado los hace el personal de patio)
  registrarRecepcion: { roles: PATIO, texto: 'registrar recepciones de aceituna' },
  gestionarTolvas: { roles: PATIO, texto: 'planificar ni vaciar tolvas' },
  // Bodega: trasvases y expediciones (solo el gerente valida la expedición de cisternas)
  gestionarBodega: { roles: GERENTE, texto: 'registrar trasvases ni expediciones' },
  gestionarUsuarios: { roles: GERENTE, texto: 'gestionar usuarios' },
});

/** Usuario por su nombre de usuario, o null. */
export function obtenerUsuario(nombreUsuario) {
  return datos().staffUsers.find((u) => u.nombreUsuario === nombreUsuario) ?? null;
}

/** Usuario por su nombre de usuario; si no existe, error. */
export function exigirUsuario(nombreUsuario) {
  const usuario = obtenerUsuario(nombreUsuario);
  if (!usuario) throw new ErrorNegocio('USUARIO_DESCONOCIDO', 'Identifíquese antes de continuar');
  return usuario;
}

/** Indica si un usuario puede hacer una acción. */
export function puede(usuario, accion) {
  const permiso = PERMISOS[accion];
  if (!permiso) throw new Error(`Acción desconocida: ${accion}`);
  return Boolean(usuario) && permiso.roles.includes(usuario.rol);
}

/** Devuelve el usuario si puede hacer la acción; si no, error (RQNF-015). */
export function exigirPermiso(nombreUsuario, accion) {
  const usuario = exigirUsuario(nombreUsuario);
  if (!puede(usuario, accion)) {
    throw new ErrorNegocio(
      'SIN_PERMISO',
      `Su rol (${ROLES[usuario.rol]}) no permite ${PERMISOS[accion].texto}`,
      { rol: usuario.rol, accion },
    );
  }
  return usuario;
}

/** Usuario de un PIN de 4 dígitos (RQNF-013), sin cambiar nada. Si no existe, error. */
export function comprobarPin(pin) {
  const usuario = datos().staffUsers.find((u) => u.pin === String(pin));
  if (!usuario) throw new ErrorNegocio('PIN_INCORRECTO', 'PIN incorrecto. Inténtelo de nuevo');
  return usuario;
}

/** Usuario de oficina (solo el gerente) por usuario o correo y contraseña, sin cambiar nada. */
export function comprobarAccesoOficina(usuarioOCorreo, contrasenya) {
  const texto = String(usuarioOCorreo ?? '').trim().toLowerCase();
  const usuario = datos().staffUsers.find(
    (u) => u.email.toLowerCase() === texto || u.nombreUsuario.toLowerCase() === texto,
  );
  if (!usuario || usuario.contrasenya !== contrasenya) {
    throw new ErrorNegocio('CREDENCIALES_INCORRECTAS', 'Usuario o contraseña incorrectos.');
  }
  if (usuario.rol !== 'gerente') {
    throw new ErrorNegocio(
      'SOLO_GERENTE',
      'El acceso de oficina es solo para el gerente. El resto del personal entra en la tablet con su PIN.',
    );
  }
  return usuario;
}

/**
 * Abre la sesión de un usuario ya identificado: pasa a estar activo (recibe
 * las alertas, REGN-011) y, si en el mismo dispositivo había otro, este deja
 * de estarlo.
 */
export function abrirSesion(nombreUsuario, nombreUsuarioAnterior = null) {
  const usuario = exigirUsuario(nombreUsuario);
  if (nombreUsuarioAnterior && nombreUsuarioAnterior !== usuario.nombreUsuario) {
    const anterior = obtenerUsuario(nombreUsuarioAnterior);
    if (anterior) anterior.activo = false;
  }
  usuario.activo = true;
  confirmarCambios();
  return usuario;
}

/** Identificación en la tablet con el PIN: comprueba el PIN y abre la sesión. */
export function identificarPorPin(pin, nombreUsuarioAnterior = null) {
  return abrirSesion(comprobarPin(pin).nombreUsuario, nombreUsuarioAnterior);
}

/** Acceso de oficina: comprueba usuario y contraseña (solo gerente) y abre la sesión. */
export function iniciarSesionOficina(usuarioOCorreo, contrasenya) {
  return abrirSesion(comprobarAccesoOficina(usuarioOCorreo, contrasenya).nombreUsuario);
}

/** Cierra la sesión: el usuario deja de estar activo. */
export function cerrarSesion(nombreUsuario) {
  const usuario = obtenerUsuario(nombreUsuario);
  if (usuario) {
    usuario.activo = false;
    confirmarCambios();
  }
  return usuario;
}

// ---------------------------------------------------------------------------
// Gestión de usuarios (solo el gerente) y perfil propio
// ---------------------------------------------------------------------------

/** Comprueba PIN, nombre de usuario y datos obligatorios de una cuenta. */
function comprobarCuenta(cuenta, actual) {
  const otros = datos().staffUsers.filter((u) => u !== actual);
  if (!cuenta.nombreCompleto || !cuenta.nombreUsuario || !cuenta.email) {
    throw new ErrorNegocio('DATO_NO_VALIDO', 'Indique el nombre, el nombre de usuario y el correo');
  }
  if (!/^\d{4}$/.test(cuenta.pin)) throw new ErrorNegocio('PIN_NO_VALIDO', 'El PIN debe tener 4 dígitos');
  if (otros.some((u) => u.pin === cuenta.pin)) throw new ErrorNegocio('PIN_EN_USO', 'Ese PIN ya lo usa otro usuario');
  if (otros.some((u) => u.nombreUsuario.toLowerCase() === cuenta.nombreUsuario.toLowerCase())) {
    throw new ErrorNegocio('USUARIO_REPETIDO', 'Ese nombre de usuario ya existe');
  }
  if (!ROLES[cuenta.rol]) throw new ErrorNegocio('DATO_NO_VALIDO', 'Rol no válido');
}

/** Si cambia el nombre de usuario, sus alertas le siguen llegando. */
function renombrarUsuario(anterior, nuevo) {
  if (anterior === nuevo) return;
  for (const alerta of datos().alertas) {
    if (alerta.destinatario === anterior) alerta.destinatario = nuevo;
  }
}

const limpiar = (texto) => String(texto ?? '').trim();

/**
 * Crea o edita una cuenta de usuario (solo el gerente, RQNF-015). La
 * contraseña solo cambia si se indica una nueva; el campo activo no se edita:
 * depende de si el usuario tiene la sesión abierta.
 *
 * @param {object} cuenta nombreCompleto, nombreUsuario, email, numeroTelefono, pin, rol y contrasenya
 * @param {string|null} nombreUsuarioActual cuenta que se edita, o null para crear una
 */
export function guardarUsuario(cuenta, nombreUsuarioActual, nombreUsuarioGestor) {
  exigirPermiso(nombreUsuarioGestor, 'gestionarUsuarios');
  const actual = nombreUsuarioActual ? exigirUsuario(nombreUsuarioActual) : null;
  const nueva = {
    nombreCompleto: limpiar(cuenta.nombreCompleto),
    nombreUsuario: limpiar(cuenta.nombreUsuario),
    email: limpiar(cuenta.email),
    numeroTelefono: limpiar(cuenta.numeroTelefono),
    pin: limpiar(cuenta.pin),
    rol: cuenta.rol,
  };
  comprobarCuenta(nueva, actual);
  const contrasenya = cuenta.contrasenya || actual?.contrasenya;
  if (!contrasenya) throw new ErrorNegocio('DATO_NO_VALIDO', 'Indique una contraseña inicial');

  if (actual) {
    renombrarUsuario(actual.nombreUsuario, nueva.nombreUsuario);
    Object.assign(actual, nueva, { contrasenya });
    confirmarCambios();
    return actual;
  }
  const usuario = { ...nueva, contrasenya, activo: false };
  datos().staffUsers.push(usuario);
  confirmarCambios();
  return usuario;
}

/**
 * Cada usuario edita su perfil. Solo el gerente puede cambiar su rol.
 *
 * @param {object} cambios nombreCompleto, nombreUsuario, email, numeroTelefono, pin y, opcionalmente, rol y contrasenya
 */
export function actualizarPerfil(nombreUsuario, cambios) {
  const usuario = exigirUsuario(nombreUsuario);
  const nueva = {
    nombreCompleto: limpiar(cambios.nombreCompleto),
    nombreUsuario: limpiar(cambios.nombreUsuario),
    email: limpiar(cambios.email),
    numeroTelefono: limpiar(cambios.numeroTelefono),
    pin: limpiar(cambios.pin),
    rol: usuario.rol === 'gerente' && cambios.rol ? cambios.rol : usuario.rol,
  };
  comprobarCuenta(nueva, usuario);
  renombrarUsuario(usuario.nombreUsuario, nueva.nombreUsuario);
  Object.assign(usuario, nueva, cambios.contrasenya ? { contrasenya: cambios.contrasenya } : {});
  confirmarCambios();
  return usuario;
}
