-- V2__create_member_locations_table.sql
-- Related table for demonstrating N+1 prevention with JOINs

CREATE TABLE member_locations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    address_type VARCHAR(20) NOT NULL DEFAULT 'home',
    address_line1 VARCHAR(255) NOT NULL,
    address_line2 VARCHAR(255),
    city VARCHAR(100) NOT NULL,
    state VARCHAR(50) NOT NULL,
    postal_code VARCHAR(20) NOT NULL,
    country VARCHAR(50) NOT NULL DEFAULT 'USA',
    is_primary BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    
    CONSTRAINT chk_address_type CHECK (address_type IN ('home', 'work', 'billing', 'mailing'))
);

-- Indexes for efficient lookups
CREATE INDEX idx_member_locations_member_id ON member_locations(member_id);
CREATE INDEX idx_member_locations_primary ON member_locations(member_id) WHERE is_primary = true;

COMMENT ON TABLE member_locations IS 'Member address locations - demonstrates N+1 prevention';
COMMENT ON COLUMN member_locations.is_primary IS 'Primary address for the member';
