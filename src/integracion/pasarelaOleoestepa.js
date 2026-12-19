/**
 * Pasarela con la Intranet de Oleoestepa (capa de datos e integración del DAS).
 *
 * Simulada: en el sistema real enviaría la caracterización de los depósitos
 * (RQF-013) y consultaría las analíticas asociadas a sus códigos QR (RQF-014).
 * Aquí responde con los datos del propio depósito.
 */
import { obtenerAlmacen } from '../datos/persistencia.js';
import { ErrorIntegracion } from '../errores.js';

let intranetDisponible = true;

/** Simula una caída de la Intranet (o su recuperación). */
export function simularDisponibilidadOleoestepa(disponible) {
  intranetDisponible = Boolean(disponible);
}

function comprobarConexion() {
  if (!intranetDisponible) {
    throw new ErrorIntegracion('Oleoestepa', 'La Intranet de Oleoestepa no responde');
  }
}

/** Caracterización y analíticas del depósito al que corresponde un código QR. */
export function obtenerCaracterizacionYAnaliticas(qr) {
  comprobarConexion();
  const deposito = obtenerAlmacen().datos.depositos.find((d) => d.codigoQR === qr);
  if (!deposito) return null;
  return {
    qr,
    deposito: deposito.codigo,
    tipo: deposito.tipo,
    acidez: deposito.acidez,
    ecologico: deposito.ecologico,
    certificado: deposito.tipo === 'Virgen Extra' ? 'AOVE' : deposito.tipo,
  };
}

/** Envía la caracterización de un depósito. Devuelve el acuse de recibo. */
export function enviarCaracterizacionDeposito(deposito) {
  comprobarConexion();
  return { deposito: deposito.codigo, qr: deposito.codigoQR, recibido: true };
}
