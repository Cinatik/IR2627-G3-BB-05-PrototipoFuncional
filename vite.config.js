import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { COOPERATIVA } from './src/config.js';
import { pwa } from './vite/pwa.js';

const raiz = (ruta) => fileURLToPath(new URL(ruta, import.meta.url));

/**
 * Sustituye en el HTML los marcadores %COOP_...% por los datos de
 * src/config.js, de modo que el nombre de la cooperativa y el dominio de
 * correo se cambian en un solo sitio.
 */
function datosCooperativa() {
  const valores = {
    '%COOP_NOMBRE%': COOPERATIVA.nombre,
    '%COOP_RAZON_SOCIAL%': COOPERATIVA.razonSocial,
    '%COOP_NOMBRE_CORTO%': COOPERATIVA.nombreCorto,
    '%COOP_MUNICIPIO%': COOPERATIVA.municipio,
    '%COOP_PROVINCIA%': COOPERATIVA.provincia,
    '%COOP_DOMINIO%': COOPERATIVA.dominioCorreo,
    '%COOP_CONTRASENYA_DEMO%': COOPERATIVA.contrasenyaDemo,
  };
  for (const [marcador, valor] of Object.entries(valores)) {
    if (typeof valor !== 'string' || valor.trim() === '' || /['"`\\<>&\n]/.test(valor)) {
      throw new Error(`src/config.js: el valor de ${marcador} está vacío o tiene caracteres no permitidos`);
    }
  }
  return {
    name: 'datos-cooperativa',
    transformIndexHtml: {
      order: 'pre',
      handler(html, { filename }) {
        return html.replace(/%COOP_[A-Z_]+%/g, (marcador) => {
          if (!(marcador in valores)) {
            throw new Error(`${filename}: marcador desconocido ${marcador}`);
          }
          return valores[marcador];
        });
      },
    },
  };
}

export default defineConfig({
  // GitHub Pages sirve el proyecto bajo /<nombre del repositorio>/.
  base: '/IR2627-G3-BB-05-PrototipoFuncional/',
  plugins: [datosCooperativa(), pwa()],
  build: {
    rolldownOptions: {
      input: {
        movil: raiz('./index.html'),
        gerencia: raiz('./gerencia.html'),
      },
    },
  },
});
