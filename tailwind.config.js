/**
 * Configuración de Tailwind CSS (v3), compilado con Vite a través de PostCSS.
 *
 * Es la misma que tenían las dos páginas en línea cuando usaban el CDN de
 * Tailwind: solo cambia la fuente sans. `content` incluye el código de la
 * interfaz porque genera HTML con clases de Tailwind.
 */
export default {
  content: ['./index.html', './gerencia.html', './src/**/*.js'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Roboto', 'sans-serif'],
      },
    },
  },
};
