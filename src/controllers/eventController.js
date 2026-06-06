import { query } from '../db/index.js';
import { snapToRoad } from '../services/osrmService.js';
import { z } from 'zod';
import { scrapeNewsText } from '../services/scraperService.js';
import { geocodeAddress } from '../services/geocodingService.js';
import { extractEventDataWithGemini, extractEventDataFromImage } from '../services/geminiService.js';

// Esquema de validación para la creación de un evento
const eventSchema = z.object({
    title: z.string({ required_error: 'El título es requerido.' })
            .min(1, 'El título no puede estar vacío.')
            .max(255, 'El título no puede superar los 255 caracteres.'),
    description: z.string().max(1000, 'La descripción no puede superar los 1000 caracteres.').optional().nullable(),
    start_time: z.string({ required_error: 'La fecha de inicio es requerida.' })
                 .refine(val => !isNaN(Date.parse(val)), { message: 'Fecha de inicio con formato inválido.' }),
    end_time: z.string({ required_error: 'La fecha de fin es requerida.' })
               .refine(val => !isNaN(Date.parse(val)), { message: 'Fecha de fin con formato inválido.' }),
    restriction_type: z.string({ required_error: 'El tipo de restricción es requerido.' })
                       .min(1, 'El tipo de restricción no puede estar vacío.')
                       .max(100, 'El tipo de restricción no puede superar los 100 caracteres.'),
    source_type: z.string().max(50).optional().default('manual'),
    start_coords: z.array(z.number(), { required_error: 'Las coordenadas de inicio son requeridas.' })
                   .length(2, 'Las coordenadas de inicio deben contener exactamente longitud y latitud [lon, lat].'),
    end_coords: z.array(z.number(), { required_error: 'Las coordenadas de fin son requeridas.' })
                 .length(2, 'Las coordenadas de fin deben contener exactamente longitud y latitud [lon, lat].')
});

export const getEvents = async (req, res) => {
    try {
        // Obtenemos solo los eventos aprobados para el mapa público
        const sql = `
            SELECT 
                id, title, description, start_time, end_time, 
                restriction_type, source_type, source_url, status,
                ST_AsGeoJSON(geom)::json as geometry
            FROM traffic_events
            WHERE status = 'approved'
            ORDER BY created_at DESC;
        `;
        const result = await query(sql);
        res.json(result.rows);
    } catch (error) {
        console.error('Error fetching events:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

export const createEvent = async (req, res) => {
    // Validar datos de entrada con Zod
    const validation = eventSchema.safeParse(req.body);
    if (!validation.success) {
        return res.status(400).json({
            error: 'Errores de validación',
            details: validation.error.issues.map(err => ({
                field: err.path.join('.'),
                message: err.message
            }))
        });
    }

    const { 
        title, description, start_time, end_time, 
        restriction_type, source_type, start_coords, end_coords 
    } = validation.data;

    // Si el usuario está autenticado, asignamos su ID. Los administradores auto-aprueban
    const creatorId = req.user ? req.user.id : null;
    const role = req.user ? req.user.role : 'free';
    const status = role === 'admin' ? 'approved' : 'pending';

    try {
        // Obtenemos el trazado de la carretera usando el servicio OSRM
        const geojsonGeometry = await snapToRoad(start_coords, end_coords);

        // Insertar en la base de datos usando ST_GeomFromGeoJSON
        const sql = `
            INSERT INTO traffic_events (
                title, description, start_time, end_time, 
                restriction_type, source_type, status, created_by, geom
            ) VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, ST_SetSRID(ST_GeomFromGeoJSON($9), 4326)
            ) RETURNING id, ST_AsGeoJSON(geom)::json as geometry;
        `;
        
        const values = [
            title, description || null, new Date(start_time), new Date(end_time), 
            restriction_type, source_type, status, creatorId,
            JSON.stringify(geojsonGeometry)
        ];

        const result = await query(sql, values);
        
        res.status(201).json({
            message: status === 'approved' 
                ? 'Evento creado y aprobado automáticamente' 
                : 'Evento reportado con éxito, pendiente de aprobación por un moderador.',
            status,
            event: result.rows[0]
        });

    } catch (error) {
        console.error('Error creating event:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

export const extractAIEvent = async (req, res) => {
    const { url } = req.body;
    if (!url) {
        return res.status(400).json({ error: 'La URL es requerida.' });
    }

    // Si el usuario está autenticado, asignamos su ID. Los administradores auto-aprueban
    const creatorId = req.user ? req.user.id : null;
    const role = req.user ? req.user.role : 'free';
    const status = role === 'admin' ? 'approved' : 'pending';

    try {
        console.log(`🤖 Iniciando extracción real para la URL: ${url}`);
        
        // 1. Scraping del texto de la noticia
        const newsText = await scrapeNewsText(url);
        console.log(`✅ Scraping exitoso. Longitud del texto: ${newsText.length} caracteres.`);

        // 2. Extracción estructurada con Gemini API
        const aiData = await extractEventDataWithGemini(newsText);
        console.log('✅ Extracción de Gemini completada:', JSON.stringify(aiData));

        // 3 y 4. Geocodificación y Snapping de múltiples rutas
        const lineStrings = [];
        const failedRoutes = [];

        for (const route of aiData.routes) {
            console.log(`Geocodificando ruta: "${route.start_street}" -> "${route.end_street}"`);
            const start_res = await geocodeAddress(route.start_street);
            const end_res = await geocodeAddress(route.end_street);

            if (!start_res || !end_res) {
                console.warn(`❌ Geocodificación fallida para: ${route.start_street}`);
                failedRoutes.push(route);
                continue;
            }

            let start_coords = start_res.coords;
            let end_coords = end_res.coords;

            // Si es la misma calle y tenemos bounding box, usamos la diagonal para trazar la vía completa
            if (route.start_street === route.end_street && start_res.bbox) {
                start_coords = [start_res.bbox[0], start_res.bbox[1]]; // lonMin, latMin
                end_coords = [start_res.bbox[2], start_res.bbox[3]];   // lonMax, latMax
            }

            const geojsonGeometry = await snapToRoad(start_coords, end_coords);
            if (geojsonGeometry.type === 'LineString') {
                lineStrings.push(geojsonGeometry.coordinates);
            }
        }

        if (lineStrings.length === 0) {
            console.warn('❌ Todas las geocodificaciones fallaron.');
            return res.status(422).json({
                error: 'Ubicaciones no encontradas en el mapa',
                message: `La IA extrajo las calles con éxito, pero ninguna se pudo localizar en el mapa.`,
                details: {
                    extracted_routes: aiData.routes,
                    title: aiData.title,
                    description: aiData.description
                }
            });
        }

        console.log(`✅ Geocodificación exitosa de ${lineStrings.length} tramos.`);

        // Construir MultiLineString
        const finalGeometry = {
            type: "MultiLineString",
            coordinates: lineStrings
        };

        // 5. Insertar en la base de datos
        const sql = `
            INSERT INTO traffic_events (
                title, description, start_time, end_time, 
                restriction_type, source_type, source_url, status, created_by, geom
            ) VALUES (
                $1, $2, $3, $4, $5, 'url', $6, $7, $8, ST_SetSRID(ST_GeomFromGeoJSON($9), 4326)
            ) RETURNING id, ST_AsGeoJSON(geom)::json as geometry;
        `;
        
        const values = [
            aiData.title, 
            aiData.description, 
            new Date(aiData.start_time), 
            new Date(aiData.end_time), 
            aiData.restriction_type, 
            url, 
            status, 
            creatorId,
            JSON.stringify(finalGeometry)
        ];

        const result = await query(sql, values);

        res.status(201).json({
            message: status === 'approved' 
                ? 'Incidencia extraída con éxito por la IA y aprobada automáticamente.' 
                : 'Incidencia extraída con éxito por la IA, pendiente de aprobación por un moderador.',
            status,
            event: {
                id: result.rows[0].id,
                title: aiData.title,
                description: aiData.description,
                start_time: aiData.start_time,
                end_time: aiData.end_time,
                restriction_type: aiData.restriction_type,
                source_type: 'url',
                source_url: url,
                geometry: result.rows[0].geometry
            }
        });
    } catch (error) {
        console.error('Error en extracción de IA real:', error);
        res.status(500).json({ 
            error: 'Error interno del servidor al procesar la noticia con IA',
            message: error.message 
        });
    }
};

// Obtener incidencias pendientes de moderar (Solo Admin)
export const getPendingEvents = async (req, res) => {
    try {
        const sql = `
            SELECT 
                id, title, description, start_time, end_time, 
                restriction_type, source_type, source_url, status,
                ST_AsGeoJSON(geom)::json as geometry
            FROM traffic_events
            WHERE status = 'pending'
            ORDER BY created_at DESC;
        `;
        const result = await query(sql);
        res.json(result.rows);
    } catch (error) {
        console.error('Error fetching pending events:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

// Obtener todas las incidencias (Solo Admin)
export const getAllEvents = async (req, res) => {
    try {
        const sql = `
            SELECT 
                id, title, description, start_time, end_time, 
                restriction_type, source_type, source_url, status,
                ST_AsGeoJSON(geom)::json as geometry
            FROM traffic_events
            ORDER BY created_at DESC;
        `;
        const result = await query(sql);
        res.json(result.rows);
    } catch (error) {
        console.error('Error fetching all events:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

// Aprobar incidencia (Solo Admin)
export const approveEvent = async (req, res) => {
    const { id } = req.params;
    try {
        const sql = `
            UPDATE traffic_events
            SET status = 'approved', updated_at = CURRENT_TIMESTAMP
            WHERE id = $1
            RETURNING id, title, status;
        `;
        const result = await query(sql, [id]);
        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Incidencia no encontrada.' });
        }
        res.json({
            message: 'Incidencia aprobada con éxito.',
            event: result.rows[0]
        });
    } catch (error) {
        console.error('Error approving event:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

// Rechazar incidencia (Solo Admin)
export const rejectEvent = async (req, res) => {
    const { id } = req.params;
    try {
        const sql = `
            UPDATE traffic_events
            SET status = 'rejected', updated_at = CURRENT_TIMESTAMP
            WHERE id = $1
            RETURNING id, title, status;
        `;
        const result = await query(sql, [id]);
        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Incidencia no encontrada.' });
        }
        res.json({
            message: 'Incidencia rechazada con éxito.',
            event: result.rows[0]
        });
    } catch (error) {
        console.error('Error rejecting event:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

// ==========================================
// NUEVO: EXTRACCIÓN CON IA (DESDE IMAGEN MÚLTIPLES CALLES)
// ==========================================
export const extractAIEventFromImage = async (req, res) => {
    const { imageBase64 } = req.body;

    if (!imageBase64) {
        return res.status(400).json({ error: 'La imagen Base64 es requerida.' });
    }

    const creatorId = req.user ? req.user.id : null;
    const role = req.user ? req.user.role : 'free';
    const status = role === 'admin' ? 'approved' : 'pending';

    try {
        console.log(`🤖 Iniciando extracción de imagen...`);
        
        // 1. Extracción estructurada con Gemini Vision
        const aiData = await extractEventDataFromImage(imageBase64);
        console.log('✅ Extracción de Gemini (Visión) completada:', JSON.stringify(aiData));

        // 2 y 3. Geocodificación y Snapping de múltiples rutas
        const lineStrings = [];
        const failedRoutes = [];

        for (const route of aiData.routes) {
            console.log(`Geocodificando ruta: "${route.start_street}" -> "${route.end_street}"`);
            const start_res = await geocodeAddress(route.start_street);
            const end_res = await geocodeAddress(route.end_street);

            if (!start_res || !end_res) {
                console.warn(`❌ Geocodificación fallida para: ${route.start_street}`);
                failedRoutes.push(route);
                continue;
            }

            let start_coords = start_res.coords;
            let end_coords = end_res.coords;

            if (route.start_street === route.end_street && start_res.bbox) {
                start_coords = [start_res.bbox[0], start_res.bbox[1]]; // lonMin, latMin
                end_coords = [start_res.bbox[2], start_res.bbox[3]];   // lonMax, latMax
            }

            const geojsonGeometry = await snapToRoad(start_coords, end_coords);
            if (geojsonGeometry.type === 'LineString') {
                lineStrings.push(geojsonGeometry.coordinates);
            }
        }

        if (lineStrings.length === 0) {
            console.warn('❌ Todas las geocodificaciones fallaron.');
            return res.status(422).json({
                error: 'Ubicaciones no encontradas en el mapa',
                message: `La IA leyó la imagen con éxito, pero ninguna calle se pudo localizar en el mapa.`,
                details: {
                    extracted_routes: aiData.routes,
                    title: aiData.title,
                    description: aiData.description
                }
            });
        }

        console.log(`✅ Geocodificación exitosa de ${lineStrings.length} tramos (desde imagen).`);

        // Construir MultiLineString
        const multiLineStringGeometry = {
            type: "MultiLineString",
            coordinates: lineStrings
        };

        const geomParam = `ST_SetSRID(ST_GeomFromGeoJSON('${JSON.stringify(multiLineStringGeometry)}'), 4326)`;

        const result = await query(`
            INSERT INTO traffic_events (title, description, start_time, end_time, restriction_type, geom, status, created_by, source_type)
            VALUES ($1, $2, $3, $4, $5, ${geomParam}, $6, $7, 'manual')
            RETURNING id, title, description, start_time, end_time, restriction_type, status, created_by, ST_AsGeoJSON(geom) as geometry
        `, [aiData.title, aiData.description, aiData.start_time, aiData.end_time, aiData.restriction_type, status, creatorId]);

        res.status(201).json({
            message: status === 'pending' ? 'Extracción por Visión completada y pendiente de moderación.' : 'Evento extraído por Visión y aprobado automáticamente.',
            event: { ...result.rows[0], geometry: JSON.parse(result.rows[0].geometry) },
            ai_details: {
                extracted_routes: aiData.routes,
                failed_routes: failedRoutes
            }
        });

    } catch (error) {
        console.error('Error en extractAIEventFromImage:', error.message);
        res.status(500).json({ error: error.message || 'Error al procesar la imagen con IA.' });
    }
};
