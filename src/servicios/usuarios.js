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

/**
 * Qué roles pueden hacer cada acción. Los operarios solo registran datos de
 * su área y el gerente puede hacerlo todo (RQNF-015).
 */
const PERMISOS = Object.freeze({
  registrarParametros: { roles: MOLINO, texto: 'registrar parámetros del molino' },
  gestionarProceso: { roles: MOLINO, texto: 'gestionar los procesos de molturación' },
  registrarIncidencia: { roles: TODOS, texto: 'registrar incidencias' },
  consultarTrazabilidad: { roles: TODOS, texto: 'consultar la trazabilidad' },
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

/**
 * Identificación rápida en la tablet con el PIN de 4 dígitos (RQNF-013). El
 * usuario pasa a estar activo y, si en la tablet había otro, deja de estarlo.
 */
export function identificarPorPin(pin, nombreUsuarioAnterior = null) {
  const usuario = datos().staffUsers.find((u) => u.pin === String(pin));
  if (!usuario) throw new ErrorNegocio('PIN_INCORRECTO', 'PIN incorrecto. Inténtelo de nuevo');
  if (nombreUsuarioAnterior && nombreUsuarioAnterior !== usuario.nombreUsuario) {
    const anterior = obtenerUsuario(nombreUsuarioAnterior);
    if (anterior) anterior.activo = false;
  }
  usuario.activo = true;
  confirmarCambios();
  return usuario;
}

/** Acceso de oficina con usuario o correo y contraseña: solo para el gerente. */
export function iniciarSesionOficina(usuarioOCorreo, contrasenya) {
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
  usuario.activo = true;
  confirmarCambios();
  return usuario;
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
