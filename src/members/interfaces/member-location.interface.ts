export interface MemberLocation {
    id: string;
    member_id: string;
    address_type: 'home' | 'work' | 'billing' | 'mailing';
    address_line1: string;
    address_line2?: string;
    city: string;
    state: string;
    postal_code: string;
    country: string;
    is_primary: boolean;
    created_at: Date;
    updated_at: Date;
}

export interface MemberWithLocation {
    id: string;
    eligibility_id: string;
    first_name: string;
    last_name: string;
    date_of_birth: Date;
    gender?: string;
    zip_code?: string;
    enrollment_status: string;
    enrollment_start_date?: Date;
    enrollment_end_date?: Date;
    plan_code?: string;
    created_at: Date;
    updated_at: Date;
    // Joined location data
    location?: MemberLocation;
}
