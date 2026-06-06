import axios from 'axios';

/**
 * Geocodifica una dirección o calle a coordenadas [longitud, latitud] usando OSM Nominatim
 * @param {string} queryStr - Dirección (ej. "Avenida del Mirón, Arucas")
 * @returns {Promise<Array|null>} - Coordenadas [longitude, latitude] o null si no se encuentra
 */
const delay = ms => new Promise(res => setTimeout(res, ms));

const parseNominatimResult = (result) => {
    const lon = parseFloat(result.lon);
    const lat = parseFloat(result.lat);
    const bbox = result.boundingbox ? [
        parseFloat(result.boundingbox[2]), // lonMin
        parseFloat(result.boundingbox[0]), // latMin
        parseFloat(result.boundingbox[3]), // lonMax
        parseFloat(result.boundingbox[1])  // latMax
    ] : null;
    return { coords: [lon, lat], bbox };
};

export const geocodeAddress = async (queryStr) => {
    if (!queryStr) return null;

    try {
        await delay(1100); // Nominatim requires absolute maximum of 1 request per second
        const response = await axios.get('https://nominatim.openstreetmap.org/search', {
            params: {
                q: queryStr,
                format: 'json',
                limit: 1,
                addressdetails: 1
            },
            headers: {
                'User-Agent': 'TrafficMapMVP/1.0 (contact: xbowe@gmail.com)' // Requerido por las políticas de Nominatim
            },
            timeout: 6000
        });

        if (response.data && response.data.length > 0) {
            return parseNominatimResult(response.data[0]);
        }
        
        // Intento de fallback: si la calle tenía nombres extraños o intersecciones, probar recortando
        if (queryStr.match(/\s+y\s+|\s+con\s+/i)) {
            const primaryPart = queryStr.split(/\s+y\s+|\s+con\s+/i)[0];
            const commaIdx = queryStr.indexOf(',');
            const cityParts = commaIdx !== -1 ? queryStr.substring(commaIdx) : '';
            const fallbackQuery = primaryPart + cityParts;
            
            console.log(`Reintentando geocodificación simplificada: "${fallbackQuery}"`);
            await delay(1100);
            const fallbackResponse = await axios.get('https://nominatim.openstreetmap.org/search', {
                params: {
                    q: fallbackQuery,
                    format: 'json',
                    limit: 1
                },
                headers: {
                    'User-Agent': 'TrafficMapMVP/1.0 (contact: xbowe@gmail.com)'
                },
                timeout: 6000
            });

            if (fallbackResponse.data && fallbackResponse.data.length > 0) {
                return parseNominatimResult(fallbackResponse.data[0]);
            }
        }

        // Intento de fallback 2: Quitar "Carretera " y ", Las Palmas" porque a veces Nominatim es quisquilloso
        const fallbackQuery2 = queryStr.replace(/Carretera\s+/i, '').replace(/,\s*Las Palmas/i, '');
        if (fallbackQuery2 !== queryStr) {
            console.log(`Reintentando geocodificación simplificada 2: "${fallbackQuery2}"`);
            await delay(1100);
            const fallbackResponse2 = await axios.get('https://nominatim.openstreetmap.org/search', {
                params: {
                    q: fallbackQuery2,
                    format: 'json',
                    limit: 1
                },
                headers: {
                    'User-Agent': 'TrafficMapMVP/1.0 (contact: xbowe@gmail.com)'
                },
                timeout: 6000
            });

            if (fallbackResponse2.data && fallbackResponse2.data.length > 0) {
                return parseNominatimResult(fallbackResponse2.data[0]);
            }
        }
        
        return null;
    } catch (error) {
        console.error(`Error geocodificando la dirección "${queryStr}":`, error.message);
        return null;
    }
};
