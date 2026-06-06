import axios from 'axios';

/**
 * Consulta a OSRM para obtener la geometría (LineString) exacta de la carretera
 * @param {Array} start - [longitude, latitude]
 * @param {Array} end - [longitude, latitude]
 * @returns {Object} - GeoJSON Geometry Object (LineString)
 */
export const snapToRoad = async (start, end) => {
    try {
        const url = `https://router.project-osrm.org/route/v1/driving/${start[0]},${start[1]};${end[0]},${end[1]}?overview=full&geometries=geojson`;
        const response = await axios.get(url);
        
        if (response.data && response.data.routes && response.data.routes.length > 0) {
            return response.data.routes[0].geometry; // Retorna el objeto GeoJSON
        } else {
            throw new Error('OSRM no devolvió una ruta válida');
        }
    } catch (error) {
        console.error('Error en servicio OSRM:', error.message);
        // Fallback: si falla OSRM, devolvemos una línea recta básica (LineString)
        return {
            type: 'LineString',
            coordinates: [start, end]
        };
    }
};
