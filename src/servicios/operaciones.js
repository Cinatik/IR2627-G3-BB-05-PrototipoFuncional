/**
 * Operaciones de servicio que modifican datos, por nombre. La interfaz las
 * ejecuta a través del modo sin conexión (modoSinConexion.ejecutar), que las
 * aplica en el momento o las deja en la cola si no hay conexión (RQNF-001).
 *
 * Los argumentos de estas operaciones son datos simples (texto, números,
 * listas y objetos), para poder guardarlos en la cola.
 */
import * as trazabilidad from './consultaTrazabilidad.js';
import * as incidencias from './gestionIncidencias.js';
import * as produccion from './registroProduccion.js';
import * as usuarios from './usuarios.js';

export const OPERACIONES = Object.freeze({
  // Registro y seguimiento de la producción (CU-001)
  'registroProduccion.guardarParametros': produccion.guardarParametros,
  'registroProduccion.iniciarFase': produccion.iniciarFase,
  'registroProduccion.finalizarFase': produccion.finalizarFase,
  'registroProduccion.omitirRamaAlperujo': produccion.omitirRamaAlperujo,
  'registroProduccion.registrarLoteAceite': produccion.registrarLoteAceite,
  'registroProduccion.registrarLoteAlperujo': produccion.registrarLoteAlperujo,
  'registroProduccion.finalizarProceso': produccion.finalizarProceso,
  // Recepciones y tolvas (CU-006 y CU-007)
  'registroProduccion.crearAgricultor': produccion.crearAgricultor,
  'registroProduccion.registrarRecepcion': produccion.registrarRecepcion,
  'registroProduccion.actualizarRecepcion': produccion.actualizarRecepcion,
  'registroProduccion.eliminarRecepcion': produccion.eliminarRecepcion,
  'registroProduccion.finalizarDescarga': produccion.finalizarDescarga,
  'registroProduccion.ejecutarPlanificacionLote': produccion.ejecutarPlanificacionLote,
  'registroProduccion.ejecutarVaciadoYCrearProceso': produccion.ejecutarVaciadoYCrearProceso,
  // Bodega (CU-004 y CU-005)
  'registroProduccion.ejecutarTrasvase': produccion.ejecutarTrasvase,
  'registroProduccion.procesarDatosExpedicion': produccion.procesarDatosExpedicion,
  'registroProduccion.firmarYGenerarAlbaran': produccion.firmarYGenerarAlbaran,
  'registroProduccion.confirmarSalidaExpedicion': produccion.confirmarSalidaExpedicion,
  // Gestión de incidencias (CU-002)
  'gestionIncidencias.registrarIncidencia': incidencias.registrarIncidencia,
  'gestionIncidencias.actualizarIncidencia': incidencias.actualizarIncidencia,
  'gestionIncidencias.cerrarIncidencia': incidencias.cerrarIncidencia,
  'gestionIncidencias.eliminarAlerta': incidencias.eliminarAlerta,
  // Consulta e informes de trazabilidad (CU-003): deja constancia del informe
  'consultaTrazabilidad.generarInforme': trazabilidad.generarInforme,
  // Usuarios: quién está trabajando (activo) para las alertas (REGN-011)
  'usuarios.abrirSesion': usuarios.abrirSesion,
  'usuarios.cerrarSesion': usuarios.cerrarSesion,
  'usuarios.guardarUsuario': usuarios.guardarUsuario,
  'usuarios.actualizarPerfil': usuarios.actualizarPerfil,
});
