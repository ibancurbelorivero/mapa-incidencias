import axios from 'axios';
import * as cheerio from 'cheerio';

/**
 * Descarga y extrae el texto limpio de un sitio web de noticias
 * @param {string} url - URL de la noticia
 * @returns {Promise<string>} - Texto limpio del artículo
 */
export const scrapeNewsText = async (url) => {
    try {
        const response = await axios.get(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
            },
            timeout: 10000 // 10 segundos de límite
        });

        const html = response.data;
        const $ = cheerio.load(html);

        // Eliminar elementos irrelevantes (publicidad, menús, scripts, estilos)
        $('script, style, iframe, nav, header, footer, noscript, aside, .advertisement, .ads, .menu').remove();

        const textParts = [];
        
        // Buscar en contenedores estándar de noticias
        $('article p, .article-body p, .story-content p, .entry-content p, main p').each((i, el) => {
            const txt = $(el).text().trim();
            if (txt.length > 20) {
                textParts.push(txt);
            }
        });

        // Fallback: extraer todos los párrafos de la página
        if (textParts.length === 0) {
            $('p').each((i, el) => {
                const txt = $(el).text().trim();
                if (txt.length > 20) {
                    textParts.push(txt);
                }
            });
        }

        // Si no hay párrafos, tomamos todo el texto del body recortado
        if (textParts.length === 0) {
            const bodyText = $('body').text().replace(/\s+/g, ' ').trim();
            return bodyText.slice(0, 5000);
        }

        // Unimos el texto del artículo y limitamos a 6000 caracteres
        return textParts.join('\n\n').slice(0, 6000);
    } catch (error) {
        console.error('Error al extraer texto de la URL:', error.message);
        throw new Error('No se pudo descargar o extraer la noticia. Verifica la URL.');
    }
};
