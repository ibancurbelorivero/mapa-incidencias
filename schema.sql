-- Extensión PostGIS necesaria
CREATE EXTENSION IF NOT EXISTS postgis;

-- Tabla de Usuarios
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(50) NOT NULL DEFAULT 'free' CHECK (role IN ('free', 'pro', 'admin')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Tabla de Suscripciones (Mock Stripe Integration)
CREATE TABLE subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    stripe_customer_id VARCHAR(255),
    stripe_subscription_id VARCHAR(255),
    status VARCHAR(50) NOT NULL DEFAULT 'inactive',
    plan_type VARCHAR(50) NOT NULL DEFAULT 'monthly',
    current_period_end TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Tabla de Eventos de Tráfico (Restricciones, Cortes)
CREATE TABLE traffic_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(255) NOT NULL,
    description TEXT,
    start_time TIMESTAMP WITH TIME ZONE NOT NULL,
    end_time TIMESTAMP WITH TIME ZONE NOT NULL,
    restriction_type VARCHAR(100) NOT NULL, -- ej. 'corte_total', 'carril_cerrado', 'obras'
    source_type VARCHAR(50) NOT NULL, -- ej. 'url', 'image', 'manual'
    source_url TEXT,
    source_image_url TEXT,
    status VARCHAR(50) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'approved', 'rejected')),
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Columna geométrica para PostGIS (Puede ser Point, LineString o Polygon)
-- Usamos GEOMETRY(Geometry, 4326) para permitir líneas o polígonos indistintamente, en SRID 4326 (WGS 84)
SELECT AddGeometryColumn('public', 'traffic_events', 'geom', 4326, 'GEOMETRY', 2);

-- Índices espaciales y temporales para optimizar consultas de la barra de tiempo y mapa
CREATE INDEX idx_traffic_events_geom ON traffic_events USING GIST (geom);
CREATE INDEX idx_traffic_events_time ON traffic_events (start_time, end_time);
CREATE INDEX idx_traffic_events_status ON traffic_events (status);
