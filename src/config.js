/**
 * Datos de la cooperativa que muestra el prototipo.
 *
 * Es el único sitio donde aparecen el nombre de la cooperativa y el dominio
 * de correo: las páginas los reciben al construir (ver vite.config.js) y los
 * datos de demostración los leen de aquí.
 *
 * Antes de publicar, el autor decide si mantiene el nombre real de la
 * cooperativa o lo anonimiza. Para anonimizarla basta con cambiar estos
 * valores (por ejemplo, nombre «Almazara Cooperativa de Ejemplo»). El
 * dominio de correo es neutro por defecto.
 *
 * Los valores se insertan tanto en el HTML como en cadenas de JavaScript,
 * así que no pueden contener comillas, barras invertidas ni los caracteres
 * < > & (la construcción falla si los tienen).
 */
export const COOPERATIVA = Object.freeze({
  /** Nombre comercial, sin forma jurídica. */
  nombre: 'La Purísima de Herrera',
  /** Nombre con forma jurídica, para documentos y cabeceras. */
  razonSocial: 'La Purísima de Herrera S.C.A.',
  /** Versión corta para espacios estrechos (menú lateral del móvil). */
  nombreCorto: 'La Purísima S.C.A.',
  /** Localidad y provincia de la almazara. */
  municipio: 'Herrera',
  provincia: 'Sevilla',
  /** Dominio de las cuentas de correo de los usuarios de demostración. */
  dominioCorreo: 'ejemplo.es',
  /** Contraseña común de los usuarios de demostración (contiene el nombre: cámbiala si lo anonimizas). */
  contrasenyaDemo: 'purisima2026',
});
