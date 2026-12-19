/**
 * Errores que comparten todas las capas.
 */

/**
 * Una regla de negocio o una validación impide la operación. El mensaje está
 * pensado para enseñárselo al usuario tal cual.
 */
export class ErrorNegocio extends Error {
  /**
   * @param {string} codigo identificador estable del error (por ejemplo LOTE_NO_VALIDO)
   * @param {string} mensaje texto para el usuario
   * @param {object} [detalles] datos para que la interfaz reaccione (campos, incidencia...)
   */
  constructor(codigo, mensaje, detalles = {}) {
    super(mensaje);
    this.name = 'ErrorNegocio';
    this.codigo = codigo;
    this.detalles = detalles;
  }
}

/** Un sistema externo (ERP, Intranet de Oleoestepa) no responde. */
export class ErrorIntegracion extends Error {
  constructor(sistema, mensaje) {
    super(mensaje);
    this.name = 'ErrorIntegracion';
    this.sistema = sistema;
  }
}
