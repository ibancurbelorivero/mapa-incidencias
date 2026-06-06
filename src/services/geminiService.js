import { GoogleGenerativeAI } from '@google/generative-ai';

// Inicializar el SDK de Gemini
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');

/**
 * Envía el texto de la noticia a Gemini para extraer los datos del corte estructurados
 * @param {string} newsText - Texto del artículo de noticias
 * @returns {Promise<Object>} - Datos estructurados (title, description, start_time, end_time, start_street, end_street, restriction_type)
 */
export const extractEventDataWithGemini = async (newsText) => {
    // Verificar si la clave de la API está configurada
    if (!process.env.GEMINI_API_KEY) {
        throw new Error('La clave GEMINI_API_KEY no está configurada en tu archivo .env. Por favor, crea una clave API de Gemini gratis en Google AI Studio y añádela.');
    }

    const prompt = `
        Analiza el siguiente texto de prensa o aviso municipal sobre restricciones de tráfico, cortes de calles, obras o eventos festivos en España.
        Extrae los datos requeridos y devuélvelos obligatoriamente como un objeto JSON puro. La respuesta no debe incluir bloques de código markdown (no uses \`\`\`json ni \`\`\`), ni explicaciones previas o posteriores. Devuelve únicamente el string JSON.

        El objeto JSON debe tener la siguiente estructura exacta:
        {
            "title": "Un título conciso en español de máximo 8 palabras (ej. 'Reasfaltado de Avenida del Mirón')",
            "description": "Breve descripción de lo que ocurre. IMPORTANTE: Si la noticia indica Puntos Kilométricos (PK) de carreteras, INCLÚYELOS detalladamente aquí para que el usuario pueda verlos.",
            "restriction_type": "Debe ser estrictamente una de estas opciones: 'obras', 'evento' o 'manifestacion'",
            "start_time": "Fecha de inicio en formato ISO 8601 (YYYY-MM-DDTHH:MM:SSZ). Si solo indica el día, usa las 08:00:00 de esa fecha. Si no dice el año, asume 2026.",
            "end_time": "Fecha de fin en formato ISO 8601 (YYYY-MM-DDTHH:MM:SSZ). Si solo indica el día, usa las 19:00:00. Si no hay fin, es indefinido o dice 'hasta nuevo aviso', asume estrictamente la fecha '2099-12-31T23:59:59Z'.",
            "routes": [
                {
                    "start_street": "Punto de inicio del tramo (calle, intersección o vía). Debe incluir siempre el municipio/provincia (ej: 'Calle Doctor Fleming, Arucas, Las Palmas')",
                    "end_street": "Punto de fin de este tramo. Si la noticia solo menciona una calle y no su fin, repite la misma calle o usa su intersección más cercana (ej: 'Calle Doctor Fleming, Arucas, Las Palmas')."
                }
            ]
        }
        IMPORTANTE: Si la noticia detalla decenas de calles (ej: Avenida Rafael Cabrera, Doctor Verneau, etc.), debes crear UN objeto dentro del array "routes" por CADA calle o tramo mencionado. Mapea la red completa.

        Texto de la noticia a analizar:
        """
        ${newsText}
        """
    `;

    let responseText;
    let modelError = null;

    try {
        console.log('🤖 Intentando generación de contenido con gemini-3.5-flash...');
        const model = genAI.getGenerativeModel({ model: 'gemini-3.5-flash' });
        const result = await model.generateContent(prompt);
        responseText = result.response.text().trim();
    } catch (error) {
        console.warn('⚠️ Falló gemini-3.5-flash, intentando fallback con gemini-2.5-flash. Motivo:', error.message);
        modelError = error;
    }

    if (modelError) {
        try {
            console.log('🤖 Intentando generación de contenido con gemini-2.5-flash...');
            const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash' });
            const result = await model.generateContent(prompt);
            responseText = result.response.text().trim();
        } catch (error2) {
            console.error('❌ Ambos modelos (gemini-3.5-flash y gemini-2.5-flash) fallaron:', error2.message);
            throw new Error(`Los modelos de Gemini fallaron al procesar la noticia. Mensaje original: ${modelError.message}. Mensaje de fallback: ${error2.message}`);
        }
    }

    try {
        console.log('🤖 RESPUESTA CRUDA DE GEMINI:', responseText);

        // Limpieza de formato markdown si el modelo decide incluirlo
        if (responseText.startsWith('```')) {
            responseText = responseText.replace(/^```json/, '').replace(/^```/, '').replace(/```$/, '').trim();
        }

        const data = JSON.parse(responseText);

        // Asegurar que contiene los campos obligatorios
        if (!data.title || !data.start_time || !data.end_time || !data.routes || !Array.isArray(data.routes) || data.routes.length === 0) {
            throw new Error('La respuesta de Gemini no incluye todos los campos requeridos o el array de rutas está vacío.');
        }

        // Forzar normalización del tipo de restricción
        if (!['obras', 'evento', 'manifestacion'].includes(data.restriction_type)) {
            data.restriction_type = 'obras';
        }

        return data;
    } catch (error) {
        console.error('Error procesando texto con Gemini API:', error.message);
        throw new Error('La IA no pudo procesar la noticia. Asegúrate de configurar una GEMINI_API_KEY válida: ' + error.message);
    }
};

/**
 * Envía una imagen a Gemini para extraer los datos del corte estructurados
 * @param {string} base64Image - Imagen en formato base64 (data:image/jpeg;base64,...)
 * @returns {Promise<Object>} - Datos estructurados
 */
export const extractEventDataFromImage = async (base64Image) => {
    if (!process.env.GEMINI_API_KEY) {
        throw new Error('La clave GEMINI_API_KEY no está configurada.');
    }

    const prompt = `
        Analiza el cartel, aviso, captura de pantalla o bando municipal adjunto sobre restricciones de tráfico, cortes de calles, obras o eventos festivos en España.
        Lee el texto de la imagen, extrae los datos requeridos y devuélvelos obligatoriamente como un objeto JSON puro. La respuesta no debe incluir bloques de código markdown (no uses \`\`\`json ni \`\`\`), ni explicaciones previas o posteriores. Devuelve únicamente el string JSON.

        IMPORTANTE REGLA DE EXTRACCIÓN (LEER ATENTAMENTE):
        1. Los avisos a veces listan "Accesos Abiertos", "Vías Alternativas" o "Carreteras Abiertas". ¡DEBES IGNORAR COMPLETAMENTE LAS CARRETERAS ABIERTAS!
        Tu objetivo es extraer ÚNICAMENTE las vías, calles o carreteras que están CERRADAS, CORTADAS o RESTRINGIDAS al tráfico.
        Usa la lógica: Si un cartel dice "Abierto desde las 22:00h", significa que el corte o restricción ocurre ANTES de esa hora. Calcula correctamente el rango "start_time" y "end_time" correspondiente al periodo de CORTE/RESTRICCIÓN.
        
        2. PROBLEMA DE MAPEO (PUNTOS KILOMÉTRICOS Y MUNICIPIOS MÚLTIPLES): Nuestro sistema de mapas NO ENTIENDE "Puntos Kilométricos", "PK", ni múltiples municipios separados por guiones.
        Si el cartel dice "GC-151 PK 0+000", DEBES OMITIR la parte del "PK" en los campos 'start_street' y 'end_street'.
        Si el cartel dice "Municipios: Artenara - La Aldea de San Nicolás", DEBES usar SOLAMENTE el primer municipio (Artenara) en los campos 'start_street' y 'end_street' para que no falle la búsqueda.
        Ejemplo incorrecto: "GC-210 (PK 9.5), Artenara - La Aldea, Las Palmas" -> Ejemplo correcto: "Carretera GC-210, Artenara, Las Palmas"

        El objeto JSON debe tener la siguiente estructura exacta:
        {
            "title": "Un título conciso en español de máximo 8 palabras",
            "description": "Breve descripción de lo que ocurre. IMPORTANTE: Si el aviso detalla Puntos Kilométricos (PK) exactos, INCLÚYELOS en este campo de descripción para que el usuario pueda leerlos y estar informado.",
            "restriction_type": "Debe ser estrictamente una de estas opciones: 'obras', 'evento' o 'manifestacion'",
            "start_time": "Fecha de inicio del CORTE en formato ISO 8601 (YYYY-MM-DDTHH:MM:SSZ). Si solo indica el día, usa las 08:00:00 de esa fecha. Si no dice el año, asume 2026.",
            "end_time": "Fecha de fin del CORTE en formato ISO 8601 (YYYY-MM-DDTHH:MM:SSZ). Si solo indica el día, usa las 19:00:00 de esa fecha. Si es indefinido o no hay fecha de fin explícita, usa estrictamente el valor '2099-12-31T23:59:59Z'.",
            "routes": [
                {
                    "start_street": "Punto de inicio del tramo CORTADO. OMITIR LOS 'PK'. Incluye siempre vía, municipio y provincia.",
                    "end_street": "Punto de fin de este tramo CORTADO. OMITIR LOS 'PK'. Si solo menciona una carretera en general, repite el nombre"
                }
            ]
        }
        ACLARACIÓN: Si el aviso detalla decenas de calles cortadas, debes crear UN objeto dentro del array "routes" por CADA calle o tramo mencionado. Mapea la red restringida completa.
    `;

    try {
        // Extraer MIME type y data de la cadena de base64 "data:image/jpeg;base64,..."
        const matches = base64Image.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
        if (!matches || matches.length !== 3) {
            throw new Error('Formato de imagen Base64 inválido.');
        }

        const mimeType = matches[1];
        const data = matches[2];

        const imagePart = {
            inlineData: {
                data: data,
                mimeType: mimeType
            }
        };

        console.log('🤖 Intentando generación de contenido multimodal con gemini-3.5-flash...');
        const model = genAI.getGenerativeModel({ model: 'gemini-3.5-flash' });
        const result = await model.generateContent([prompt, imagePart]);
        let responseText = result.response.text().trim();

        console.log('🤖 RESPUESTA CRUDA DE GEMINI (VISIÓN):', responseText);

        if (responseText.startsWith('```')) {
            responseText = responseText.replace(/^```json/, '').replace(/^```/, '').replace(/```$/, '').trim();
        }

        const jsonResult = JSON.parse(responseText);

        if (!jsonResult.title || !jsonResult.start_time || !jsonResult.end_time || !jsonResult.routes || !Array.isArray(jsonResult.routes) || jsonResult.routes.length === 0) {
            throw new Error('La respuesta de Gemini no incluye todos los campos requeridos o el array de rutas está vacío.');
        }

        if (!['obras', 'evento', 'manifestacion'].includes(jsonResult.restriction_type)) {
            jsonResult.restriction_type = 'obras';
        }

        return jsonResult;
    } catch (error) {
        console.error('Error procesando imagen con Gemini API:', error.message);
        throw new Error('La IA no pudo procesar la imagen: ' + error.message);
    }
};
