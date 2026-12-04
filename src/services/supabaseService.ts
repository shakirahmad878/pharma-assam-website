/**
 * RepPulse Supabase Database Synchronization Service (Web Edition)
 * -----------------------------------------------------------------
 * Seamlessly connects the Web Portal and Mobile APK with live Supabase PostgreSQL.
 * Handles:
 * - Doctors Directory (live geofence GPS, tiers, targets, specialties)
 * - Chemists & Stockists / Firms Directory (Distributors, Retailers, Stockists)
 * - Employees & Team Management (Division isolation, PINs, Roles)
 * - Visits / DCR Records
 * - Doctor Deletion Requests & Field Approvals
 */

import { SUPABASE_CONFIG, isSupabaseConfigured } from '../config/supabase';
import { AdminAnnouncementService } from './adminAnnouncementService';
import {
  Doctor,
  Chemist,
  Product,
  User,
  Company,
  Territory,
  DCRRecord,
  LocationTelemetryPoint,
  TourPlanItem,
  POBOrder,
  ExpenseClaim,
  MedicalSpecialty,
  DoctorTier,
  UserRole,
} from '../types';

export interface DoctorDeletionRequest {
  id: string;
  doctorId: string;
  doctorName: string;
  reason: string;
  requestedBy: string;
  requestedAt: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewedBy?: string;
  reviewedAt?: string;
  reviewComment?: string;
}

export function normalizeDoctor(raw: any): Doctor {
  if (!raw) {
    return {
      id: `doc-${Date.now()}`,
      name: 'Dr. Physician',
      qualification: 'MBBS',
      specialty: 'General Medicine',
      tier: 'A',
      clinicName: 'Clinic Chamber',
      clinicLocation: { latitude: 24.8146, longitude: 92.8037, address: 'Silchar, Assam' },
      geofenceRadiusMeters: 100,
      territoryId: 'route-cachar-01',
      territoryName: 'Silchar Central',
      phone: '+91 9435000000',
      visitingHours: '10:00 AM - 02:00 PM, 05:00 PM - 08:30 PM',
      preferredVisitDays: ['Mon', 'Wed', 'Fri'],
      averagePatientsPerDay: 35,
      potentialScore: 85,
      monthlyVisitTarget: 8,
      monthlyVisitsCompleted: 0,
      companyId: 'comp-01',
      companyName: 'New Life Care Laboratories Pvt. Ltd.',
    };
  }

  const lat = typeof raw.clinicLocation?.latitude === 'number'
    ? raw.clinicLocation.latitude
    : typeof raw.latitude === 'number'
    ? raw.latitude
    : 24.8146;

  const lng = typeof raw.clinicLocation?.longitude === 'number'
    ? raw.clinicLocation.longitude
    : typeof raw.longitude === 'number'
    ? raw.longitude
    : 92.8037;

  const address = raw.clinicLocation?.address || raw.clinic_address || raw.clinicAddress || raw.area || raw.address || 'Silchar, Assam';

  // Normalize tier format
  let tierVal: DoctorTier = 'A';
  const rawTier = String(raw.tier || '').toUpperCase();
  if (rawTier === 'A_PLUS' || rawTier === 'A+') tierVal = 'A_PLUS';
  else if (rawTier === 'B') tierVal = 'B';
  else if (rawTier === 'C') tierVal = 'C';
  else tierVal = 'A';

  return {
    id: String(raw.id || `doc-${Date.now()}`),
    name: raw.name || 'Doctor',
    qualification: raw.qualification || 'MBBS',
    specialty: (raw.specialty || 'General Medicine') as MedicalSpecialty,
    tier: tierVal,
    clinicName: raw.clinic_name || raw.clinicName || 'Clinic Chamber',
    clinicLocation: {
      latitude: lat,
      longitude: lng,
      address: address,
    },
    geofenceRadiusMeters: typeof raw.geofence_radius_meters === 'number' 
      ? raw.geofence_radius_meters 
      : (typeof raw.geofenceRadiusMeters === 'number' ? raw.geofenceRadiusMeters : 100),
    territoryId: raw.route_id || raw.routeId || raw.territoryId || 'route-cachar-01',
    territoryName: raw.area || raw.territoryName || raw.district || 'Silchar Central',
    phone: raw.phone || '+91 9435000000',
    email: raw.email || '',
    visitingHours: raw.visitingHours || '10:00 AM - 02:00 PM, 05:00 PM - 08:30 PM',
    preferredVisitDays: Array.isArray(raw.preferredVisitDays) ? raw.preferredVisitDays : ['Mon', 'Wed', 'Fri'],
    averagePatientsPerDay: typeof raw.averagePatientsPerDay === 'number' ? raw.averagePatientsPerDay : 35,
    potentialScore: typeof raw.potentialScore === 'number' ? raw.potentialScore : 85,
    lastVisitedDate: raw.last_visit_date || raw.lastVisitedDate || raw.lastVisitDate,
    monthlyVisitTarget: typeof raw.monthly_visit_target === 'number' 
      ? raw.monthly_visit_target 
      : (typeof raw.monthlyVisitTarget === 'number' ? raw.monthlyVisitTarget : 8),
    monthlyVisitsCompleted: typeof raw.completed_visits_this_month === 'number'
      ? raw.completed_visits_this_month
      : (typeof raw.monthlyVisitsCompleted === 'number' ? raw.monthlyVisitsCompleted : 0),
    companyId: raw.companyId || 'comp-01',
    companyName: raw.companyName || 'New Life Care Laboratories Pvt. Ltd.',
  };
}

export function normalizeChemist(raw: any): Chemist {
  if (!raw) {
    return {
      id: `chem-${Date.now()}`,
      name: 'Chemist Proprietor',
      shopName: 'Pharmacy Store',
      drugLicenseNumber: 'DL-18/AS',
      gstNumber: '18AABCS1234D1Z2',
      phone: '+91 9435000000',
      contactPerson: 'Chemist',
      associatedDoctors: [],
      location: { latitude: 24.8162, longitude: 92.8015, address: 'Silchar, Assam' },
      averageMonthlyTurnover: 450000,
      territoryId: 'TER-01',
      territoryName: 'Silchar Central',
      companyId: 'comp-01',
      companyName: 'New Life Care Laboratories Pvt. Ltd.',
    };
  }

  const lat = typeof raw.location?.latitude === 'number'
    ? raw.location.latitude
    : typeof raw.latitude === 'number'
    ? raw.latitude
    : 24.8162;

  const lng = typeof raw.location?.longitude === 'number'
    ? raw.location.longitude
    : typeof raw.longitude === 'number'
    ? raw.longitude
    : 92.8015;

  const address = raw.location?.address || raw.address || raw.firmAddress || (raw.area ? `${raw.area}, ${raw.district || ''}` : 'Silchar, Assam');

  return {
    id: String(raw.id || `chem-${Date.now()}`),
    name: raw.contact_person || raw.name || raw.contactPerson || 'Proprietor',
    shopName: raw.name || raw.shopName || raw.firmName || 'Pharmacy Store',
    drugLicenseNumber: raw.dl_number || raw.drugLicenseNumber || raw.dlNumber || 'DL-18/AS',
    gstNumber: raw.gstNumber || '18AABCS1234D1Z2',
    phone: raw.phone || '+91 9435000000',
    contactPerson: raw.contact_person || raw.contactPerson || raw.name || 'Pharmacist',
    associatedDoctors: Array.isArray(raw.associatedDoctors) ? raw.associatedDoctors : [],
    location: {
      latitude: lat,
      longitude: lng,
      address: address,
    },
    averageMonthlyTurnover: typeof raw.averageMonthlyTurnover === 'number' ? raw.averageMonthlyTurnover : 450000,
    territoryId: raw.route_id || raw.routeId || raw.territoryId || 'TER-01',
    territoryName: raw.area || raw.territoryName || raw.district || 'Silchar Central',
    companyId: raw.companyId || 'comp-01',
    companyName: raw.companyName || 'New Life Care Laboratories Pvt. Ltd.',
  };
}

export class SupabaseService {
  private static getHeaders() {
    const token = AdminAnnouncementService.getAccessToken();
    return {
      apikey: SUPABASE_CONFIG.apiKey,
      Authorization: `Bearer ${token || SUPABASE_CONFIG.apiKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    };
  }

  public static isConnected(): boolean {
    return isSupabaseConfigured();
  }

  // ==========================================
  // 1. DOCTORS DIRECTORY
  // ==========================================

  public static async fetchDoctors(): Promise<Doctor[]> {
    if (!this.isConnected()) return [];
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/doctors?order=name.asc`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      if (!res.ok) {
        throw new Error(`Supabase error: ${res.status} ${await res.text()}`);
      }
      const raw = await res.json();
      return raw.map((d: any) => normalizeDoctor(d));
    } catch (err) {
      console.warn('[SupabaseService] fetchDoctors error:', err);
      return [];
    }
  }

  public static async fetchDoctorsPaginated(options: {
    page?: number;
    pageSize?: number;
    search?: string;
    district?: string;
  }): Promise<{ doctors: Doctor[]; totalCount: number }> {
    if (!this.isConnected()) return { doctors: [], totalCount: 0 };
    try {
      const page = options.page || 1;
      const pageSize = options.pageSize || 50;
      const offset = (page - 1) * pageSize;

      let query = `${SUPABASE_CONFIG.url}/rest/v1/doctors?order=name.asc&limit=${pageSize}&offset=${offset}`;
      if (options.district && options.district !== 'ALL') {
        query += `&district=eq.${encodeURIComponent(options.district)}`;
      }
      if (options.search) {
        query += `&or=(name.ilike.*${encodeURIComponent(options.search)}*,clinic_name.ilike.*${encodeURIComponent(options.search)}*,area.ilike.*${encodeURIComponent(options.search)}*)`;
      }

      const res = await fetch(query, {
        method: 'GET',
        headers: {
          ...this.getHeaders(),
          Prefer: 'count=exact',
        },
      });

      if (!res.ok) {
        throw new Error(`Supabase error: ${res.status}`);
      }

      const contentRange = res.headers.get('content-range');
      let totalCount = 0;
      if (contentRange) {
        const parts = contentRange.split('/');
        if (parts.length > 1) {
          totalCount = parseInt(parts[1], 10) || 0;
        }
      }

      const raw = await res.json();
      const doctors = raw.map((d: any) => normalizeDoctor(d));
      if (!totalCount) totalCount = doctors.length;

      return { doctors, totalCount };
    } catch (err) {
      console.warn('[SupabaseService] fetchDoctorsPaginated error:', err);
      return { doctors: [], totalCount: 0 };
    }
  }

  public static subscribeDoctors(onUpdate: (doctors: Doctor[]) => void): () => void {
    if (!this.isConnected()) return () => {};
    // Initial fetch
    this.fetchDoctors().then(onUpdate).catch(() => {});
    // Periodic poll every 30 seconds for live sync with APK field inputs
    const interval = setInterval(async () => {
      const docs = await this.fetchDoctors();
      if (docs.length > 0) onUpdate(docs);
    }, 30000);
    return () => clearInterval(interval);
  }

  public static async saveDoctor(doctor: Doctor): Promise<void> {
    if (!this.isConnected()) return;
    try {
      const district = doctor.territoryName?.includes('Hailakandi') ? 'Hailakandi' :
                       doctor.territoryName?.includes('Karimganj') ? 'Karimganj' :
                       doctor.territoryName?.includes('Aizawl') ? 'Aizawl' :
                       doctor.territoryName?.includes('Tripura') ? 'Tripura' : 'Cachar';

      const payload = {
        id: doctor.id,
        name: doctor.name,
        specialty: doctor.specialty || 'General Physician',
        qualification: doctor.qualification || 'MBBS',
        clinic_name: doctor.clinicName,
        clinic_address: doctor.clinicLocation?.address || '',
        area: doctor.territoryName || 'Silchar',
        district: district,
        phone: doctor.phone || '',
        tier: doctor.tier === 'A_PLUS' ? 'A_PLUS' : (doctor.tier || 'A'),
        monthly_visit_target: doctor.monthlyVisitTarget || 8,
        completed_visits_this_month: doctor.monthlyVisitsCompleted || 0,
        today_visit_status: 'PENDING',
        last_visit_date: doctor.lastVisitedDate || null,
        route_id: doctor.territoryId || 'route-cachar-01',
        latitude: doctor.clinicLocation?.latitude || 24.8146,
        longitude: doctor.clinicLocation?.longitude || 92.8037,
        geofence_radius_meters: doctor.geofenceRadiusMeters || 100,
        is_assigned_to_me: false,
        updated_at: new Date().toISOString(),
      };

      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/doctors`, {
        method: 'POST',
        headers: { ...this.getHeaders(), Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        if (res.status === 401) AdminAnnouncementService.clearSession();
        throw new Error(`Unable to save doctor (HTTP ${res.status}).`);
      }
    } catch (err) {
      console.warn('[SupabaseService] saveDoctor error:', err);
    }
  }

  public static async updateDoctor(id: string, updates: Partial<Doctor>): Promise<void> {
    if (!this.isConnected()) return;
    try {
      const payload: any = { updated_at: new Date().toISOString() };
      if (updates.name !== undefined) payload.name = updates.name;
      if (updates.qualification !== undefined) payload.qualification = updates.qualification;
      if (updates.specialty !== undefined) payload.specialty = updates.specialty;
      if (updates.clinicName !== undefined) payload.clinic_name = updates.clinicName;
      if (updates.clinicLocation?.address !== undefined) payload.clinic_address = updates.clinicLocation.address;
      if (updates.phone !== undefined) payload.phone = updates.phone;
      if (updates.tier !== undefined) payload.tier = updates.tier === 'A_PLUS' ? 'A_PLUS' : updates.tier;
      if (updates.monthlyVisitTarget !== undefined) payload.monthly_visit_target = updates.monthlyVisitTarget;
      if (updates.monthlyVisitsCompleted !== undefined) payload.completed_visits_this_month = updates.monthlyVisitsCompleted;
      if (updates.lastVisitedDate !== undefined) payload.last_visit_date = updates.lastVisitedDate;
      if (updates.territoryId !== undefined) payload.route_id = updates.territoryId;
      if (updates.clinicLocation?.latitude !== undefined) payload.latitude = updates.clinicLocation.latitude;
      if (updates.clinicLocation?.longitude !== undefined) payload.longitude = updates.clinicLocation.longitude;
      if (updates.geofenceRadiusMeters !== undefined) payload.geofence_radius_meters = updates.geofenceRadiusMeters;

      await fetch(`${SUPABASE_CONFIG.url}/rest/v1/doctors?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: this.getHeaders(),
        body: JSON.stringify(payload),
      });
    } catch (err) {
      console.warn('[SupabaseService] updateDoctor error:', err);
    }
  }

  public static async deleteDoctor(id: string): Promise<void> {
    if (!this.isConnected()) return;
    try {
      await fetch(`${SUPABASE_CONFIG.url}/rest/v1/doctors?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: this.getHeaders(),
      });
    } catch (err) {
      console.warn('[SupabaseService] deleteDoctor error:', err);
    }
  }

  // ==========================================
  // 2. CHEMISTS & STOCKISTS / FIRMS
  // ==========================================

  public static async fetchChemists(): Promise<Chemist[]> {
    if (!this.isConnected()) return [];
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/firms?order=name.asc`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      if (!res.ok) {
        throw new Error(`Supabase error: ${res.status}`);
      }
      const raw = await res.json();
      return raw.map((f: any) => normalizeChemist(f));
    } catch (err) {
      console.warn('[SupabaseService] fetchChemists error:', err);
      return [];
    }
  }

  public static async fetchChemistsPaginated(options: {
    page?: number;
    pageSize?: number;
    search?: string;
    district?: string;
  }): Promise<{ chemists: Chemist[]; totalCount: number }> {
    if (!this.isConnected()) return { chemists: [], totalCount: 0 };
    try {
      const page = options.page || 1;
      const pageSize = options.pageSize || 50;
      const offset = (page - 1) * pageSize;

      let query = `${SUPABASE_CONFIG.url}/rest/v1/firms?order=name.asc&limit=${pageSize}&offset=${offset}`;
      if (options.district && options.district !== 'ALL') {
        query += `&district=eq.${encodeURIComponent(options.district)}`;
      }
      if (options.search) {
        query += `&or=(name.ilike.*${encodeURIComponent(options.search)}*,contact_person.ilike.*${encodeURIComponent(options.search)}*,area.ilike.*${encodeURIComponent(options.search)}*)`;
      }

      const res = await fetch(query, {
        method: 'GET',
        headers: {
          ...this.getHeaders(),
          Prefer: 'count=exact',
        },
      });

      if (!res.ok) {
        throw new Error(`Supabase error: ${res.status}`);
      }

      const contentRange = res.headers.get('content-range');
      let totalCount = 0;
      if (contentRange) {
        const parts = contentRange.split('/');
        if (parts.length > 1) {
          totalCount = parseInt(parts[1], 10) || 0;
        }
      }

      const raw = await res.json();
      const chemists = raw.map((f: any) => normalizeChemist(f));
      if (!totalCount) totalCount = chemists.length;

      return { chemists, totalCount };
    } catch (err) {
      console.warn('[SupabaseService] fetchChemistsPaginated error:', err);
      return { chemists: [], totalCount: 0 };
    }
  }

  public static subscribeChemists(onUpdate: (chemists: Chemist[]) => void): () => void {
    if (!this.isConnected()) return () => {};
    this.fetchChemists().then(onUpdate).catch(() => {});
    const interval = setInterval(async () => {
      const chems = await this.fetchChemists();
      if (chems.length > 0) onUpdate(chems);
    }, 30000);
    return () => clearInterval(interval);
  }

  public static async saveChemist(chemist: Chemist): Promise<void> {
    if (!this.isConnected()) return;
    try {
      const district = chemist.territoryName?.includes('Hailakandi') ? 'Hailakandi' :
                       chemist.territoryName?.includes('Karimganj') ? 'Karimganj' :
                       chemist.territoryName?.includes('Aizawl') ? 'Aizawl' :
                       chemist.territoryName?.includes('Tripura') ? 'Tripura' : 'Cachar';

      const payload = {
        id: chemist.id,
        name: chemist.shopName,
        type: 'Retailer',
        contact_person: chemist.contactPerson || chemist.name,
        phone: chemist.phone,
        dl_number: chemist.drugLicenseNumber || 'AS-REG-2026-DL-0000',
        area: chemist.territoryName || 'Silchar',
        district: district,
        address: chemist.location?.address || 'Silchar, Assam',
        latitude: chemist.location?.latitude || null,
        longitude: chemist.location?.longitude || null,
        updated_at: new Date().toISOString(),
      };

      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/firms`, {
        method: 'POST',
        headers: { ...this.getHeaders(), Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        if (res.status === 401) AdminAnnouncementService.clearSession();
        throw new Error(`Unable to save chemist (HTTP ${res.status}).`);
      }
    } catch (err) {
      console.warn('[SupabaseService] saveChemist error:', err);
    }
  }

  public static async updateChemist(id: string, updates: Partial<Chemist>): Promise<void> {
    if (!this.isConnected()) return;
    try {
      const payload: any = { updated_at: new Date().toISOString() };
      if (updates.shopName !== undefined) payload.name = updates.shopName;
      if (updates.contactPerson !== undefined) payload.contact_person = updates.contactPerson;
      if (updates.phone !== undefined) payload.phone = updates.phone;
      if (updates.drugLicenseNumber !== undefined) payload.dl_number = updates.drugLicenseNumber;
      if (updates.location?.address !== undefined) payload.address = updates.location.address;

      await fetch(`${SUPABASE_CONFIG.url}/rest/v1/firms?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: this.getHeaders(),
        body: JSON.stringify(payload),
      });
    } catch (err) {
      console.warn('[SupabaseService] updateChemist error:', err);
    }
  }

  public static async deleteChemist(id: string): Promise<void> {
    if (!this.isConnected()) return;
    try {
      await fetch(`${SUPABASE_CONFIG.url}/rest/v1/firms?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: this.getHeaders(),
      });
    } catch (err) {
      console.warn('[SupabaseService] deleteChemist error:', err);
    }
  }

  // ==========================================
  // 3. PRODUCTS
  // ==========================================

  public static async fetchProducts(): Promise<Product[]> {
    if (!this.isConnected()) return [];
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/products?order=name.asc`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      if (!res.ok) throw new Error(`Supabase error: ${res.status}`);
      const raw = await res.json();
      if (!Array.isArray(raw)) return [];
      return raw.map((p: any) => ({
        id: p.id,
        name: p.name || p.brand_name || 'Product',
        brandName: p.brand_name || p.name || 'Product',
        genericName: p.generic_name || '',
        genericComposition: p.generic_name || '',
        activeMolecules: p.generic_name ? [p.generic_name] : [],
        category: p.category || 'General',
        therapeuticSegment: p.division || p.category || 'All Segments',
        dosageForm: p.formulation || 'Tablet',
        packSize: p.pack_size || 'Standard',
        mrp: Number(p.mrp || 0),
        ptr: Number(p.ptr || 0),
        pts: Number(p.pts || 0),
        indication: p.indications || '',
        clinicalHighlights: Array.isArray(p.key_usp)
          ? p.key_usp
          : typeof p.key_usp === 'string' && p.key_usp
          ? [p.key_usp]
          : [],
        imageUrl: '',
        companyId: 'comp-01',
        companyName: 'New Life Care Laboratories Pvt. Ltd.',
      }));
    } catch (err) {
      console.warn('[SupabaseService] fetchProducts error:', err);
      return [];
    }
  }

  public static subscribeProducts(onUpdate: (products: Product[]) => void): () => void {
    this.fetchProducts()
      .then((p) => {
        if (Array.isArray(p)) onUpdate(p);
      })
      .catch(() => {});
    return () => {};
  }

  public static async saveProduct(product: Product): Promise<void> {
    if (!this.isConnected()) return;
    try {
      await fetch(`${SUPABASE_CONFIG.url}/rest/v1/products`, {
        method: 'POST',
        headers: { ...this.getHeaders(), Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify({
          id: product.id,
          name: product.name,
          brand_name: product.brandName || product.name,
          generic_name: product.genericComposition || product.genericName || '',
          category: product.category || 'General',
          formulation: product.dosageForm || 'Tablet',
          pack_size: product.packSize || 'Standard',
          mrp: product.mrp || 0,
          ptr: product.ptr || 0,
          pts: product.pts || 0,
          gst_rate: 5,
          indications: product.indication || '',
          key_usp: JSON.stringify(product.clinicalHighlights || []),
          is_active: true,
          updated_at: new Date().toISOString(),
        }),
      });
    } catch (err) {
      console.warn('[SupabaseService] saveProduct error:', err);
    }
  }

  public static async updateProduct(id: string, updates: Partial<Product>): Promise<void> {
    if (!this.isConnected()) return;
    try {
      const payload: Record<string, any> = { updated_at: new Date().toISOString() };
      if (updates.name !== undefined) payload.name = updates.name;
      if (updates.brandName !== undefined) payload.brand_name = updates.brandName;
      if (updates.genericComposition !== undefined) payload.generic_name = updates.genericComposition;
      if (updates.category !== undefined) payload.category = updates.category;
      if (updates.dosageForm !== undefined) payload.formulation = updates.dosageForm;
      if (updates.packSize !== undefined) payload.pack_size = updates.packSize;
      if (updates.mrp !== undefined) payload.mrp = updates.mrp;
      if (updates.ptr !== undefined) payload.ptr = updates.ptr;
      if (updates.pts !== undefined) payload.pts = updates.pts;
      if (updates.indication !== undefined) payload.indications = updates.indication;
      await fetch(`${SUPABASE_CONFIG.url}/rest/v1/products?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: this.getHeaders(),
        body: JSON.stringify(payload),
      });
    } catch (err) {
      console.warn('[SupabaseService] updateProduct error:', err);
    }
  }

  public static async deleteProduct(id: string): Promise<void> {
    if (!this.isConnected()) return;
    try {
      await fetch(`${SUPABASE_CONFIG.url}/rest/v1/products?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: this.getHeaders(),
      });
    } catch (err) {
      console.warn('[SupabaseService] deleteProduct error:', err);
    }
  }

  // ==========================================

  // ==========================================
  // 3B. TERRITORIES & LIVE TELEMETRY / VISITS
  // ==========================================

  public static async fetchTerritories(): Promise<Territory[]> {
    if (!this.isConnected()) return [];
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/territories?order=name.asc`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      if (!res.ok) return [];
      const raw = await res.json();
      return raw.map((t: any) => ({
        id: t.id,
        code: t.code,
        name: t.name,
        zone: t.state === 'Assam' ? 'Barak Valley Zone' : `${t.state} Zone`,
        state: t.state || 'Assam',
        headquarter: t.headquarter_name || t.name,
        assignedManagerId: 'usr-nlcl-0003',
        assignedMRIds: t.id === 'terr-karimganj' ? ['usr-nlcl-0004'] : (t.id === 'terr-silchar' ? ['usr-nlcl-0005'] : []),
        doctorCount: t.id === 'terr-karimganj' ? 24 : (t.id === 'terr-silchar' ? 15 : 8),
        chemistCount: t.id === 'terr-karimganj' ? 12 : (t.id === 'terr-silchar' ? 8 : 4),
        companyId: 'comp-01',
        companyName: 'New Life Care Laboratories Pvt. Ltd.',
      }));
    } catch (err) {
      console.warn('[SupabaseService] fetchTerritories error:', err);
      return [];
    }
  }

  public static async fetchLiveAttendance(): Promise<any[]> {
    if (!this.isConnected()) return [];
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/attendance?order=created_at.desc&limit=50`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      if (!res.ok) {
        if (res.status === 401) AdminAnnouncementService.clearSession();
        throw new Error(`Unable to load live attendance (HTTP ${res.status}).`);
      }
      return await res.json();
    } catch (err) {
      console.warn('[SupabaseService] fetchLiveAttendance error:', err);
      throw err instanceof Error ? err : new Error('Unable to load live attendance.');
    }
  }

  public static async fetchAttendancePaginated(options: {
    page?: number;
    pageSize?: number;
    search?: string;
    role?: string;
    employeeIds?: string[];
    status?: string;
    startDate?: string;
    endDate?: string;
    selfieFilter?: 'ALL' | 'HAS_SELFIE' | 'NO_SELFIE';
  }): Promise<{ records: any[]; totalCount: number }> {
    if (!this.isConnected()) return { records: [], totalCount: 0 };
    if (Array.isArray(options.employeeIds) && options.employeeIds.length === 0) {
      return { records: [], totalCount: 0 };
    }
    try {
      const page = options.page || 1;
      const pageSize = options.pageSize || 20;
      const offset = (page - 1) * pageSize;

      let query = `${SUPABASE_CONFIG.url}/rest/v1/attendance?order=date.desc,created_at.desc&limit=${pageSize}&offset=${offset}`;

      if (Array.isArray(options.employeeIds) && options.employeeIds.length > 0) {
        const inList = options.employeeIds.map((id) => encodeURIComponent(id)).join(',');
        query += `&employee_id=in.(${inList})`;
      }
      if (options.status && options.status !== 'ALL') {
        query += `&status=eq.${encodeURIComponent(options.status)}`;
      }
      if (options.startDate) {
        query += `&date=gte.${encodeURIComponent(options.startDate)}`;
      }
      if (options.endDate) {
        query += `&date=lte.${encodeURIComponent(options.endDate)}`;
      }
      if (options.selfieFilter === 'HAS_SELFIE') {
        query += `&or=(start_work_photo_path.not.is.null,selfie_url.not.is.null)`;
      } else if (options.selfieFilter === 'NO_SELFIE') {
        query += `&start_work_photo_path.is.null&selfie_url.is.null`;
      }
      if (options.search) {
        query += `&or=(employee_name.ilike.*${encodeURIComponent(options.search)}*,employee_id.ilike.*${encodeURIComponent(options.search)}*)`;
      }

      const res = await fetch(query, {
        method: 'GET',
        headers: {
          ...this.getHeaders(),
          Prefer: 'count=exact',
        },
      });

      if (!res.ok) {
        if (res.status === 401) AdminAnnouncementService.clearSession();
        throw new Error(`Unable to load attendance records (HTTP ${res.status}).`);
      }

      const contentRange = res.headers.get('content-range');
      let totalCount = 0;
      if (contentRange) {
        const parts = contentRange.split('/');
        if (parts.length > 1) {
          totalCount = parseInt(parts[1], 10) || 0;
        }
      }

      const raw = await res.json();
      if (!totalCount) totalCount = raw.length;

      return { records: raw, totalCount };
    } catch (err) {
      console.warn('[SupabaseService] fetchAttendancePaginated error:', err);
      throw err instanceof Error ? err : new Error('Unable to load attendance records from Supabase.');
    }
  }

  public static async getAttendancePhotoSignedUrl(
    storagePath: string,
    expiresInSeconds: number = 3600
  ): Promise<string | null> {
    if (!this.isConnected() || !storagePath || storagePath.startsWith('file://')) return null;
    try {
      const cleanPath = storagePath.replace(/^\/+/, '');
      const encodedPath = cleanPath
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/');

      let adminToken: string | null = null;
      try {
        const exp = Number(localStorage.getItem('reppulse_admin_supabase_token_exp') || '0');
        const tok = localStorage.getItem('reppulse_admin_supabase_token');
        if (tok && (!exp || Date.now() < exp * 1000 - 30000)) {
          adminToken = tok;
        }
      } catch {}

      const headers: Record<string, string> = adminToken
        ? {
            apikey: SUPABASE_CONFIG.apiKey,
            Authorization: `Bearer ${adminToken}`,
            'Content-Type': 'application/json',
          }
        : this.getHeaders();

      const res = await fetch(
        `${SUPABASE_CONFIG.url}/storage/v1/object/sign/attendance-photos/${encodedPath}`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ expiresIn: expiresInSeconds }),
        }
      );

      if (!res.ok) return null;
      const data = await res.json();
      const rawSigned = data?.signedURL || data?.signedUrl;
      if (!rawSigned) return null;
      if (rawSigned.startsWith('http://') || rawSigned.startsWith('https://')) {
        return rawSigned;
      }
      return `${SUPABASE_CONFIG.url}/storage/v1${rawSigned.startsWith('/') ? '' : '/'}${rawSigned}`;
    } catch (err) {
      console.warn('[SupabaseService] getAttendancePhotoSignedUrl error:', err);
      return null;
    }
  }

  public static async fetchVisits(): Promise<any[]> {
    if (!this.isConnected()) return [];
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/visits?order=timestamp.desc&limit=100`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      if (!res.ok) {
        if (res.status === 401) AdminAnnouncementService.clearSession();
        throw new Error(`Unable to load verified visits (HTTP ${res.status}).`);
      }
      return await res.json();
    } catch (err) {
      console.warn('[SupabaseService] fetchVisits error:', err);
      throw err instanceof Error ? err : new Error('Unable to load verified visits.');
    }
  }

  public static async fetchVisitsPaginated(options: {
    page?: number;
    pageSize?: number;
    employeeId?: string;
    customerType?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
  } = {}): Promise<{ records: any[]; totalCount: number }> {
    if (!this.isConnected()) return { records: [], totalCount: 0 };
    try {
      const {
        page = 1,
        pageSize = 25,
        employeeId,
        customerType,
        status,
        startDate,
        endDate,
        search,
      } = options;

      const offset = (page - 1) * pageSize;
      const queryParts: string[] = [
        'order=timestamp.desc',
        `limit=${pageSize}`,
        `offset=${offset}`,
      ];

      if (employeeId && employeeId !== 'ALL') {
        queryParts.push(`employee_id=eq.${encodeURIComponent(employeeId)}`);
      }
      if (customerType && customerType !== 'ALL') {
        queryParts.push(`customer_type=eq.${encodeURIComponent(customerType)}`);
      }
      if (status && status !== 'ALL') {
        queryParts.push(`status=eq.${encodeURIComponent(status)}`);
      }
      if (startDate) {
        queryParts.push(`visit_date=gte.${startDate}`);
      }
      if (endDate) {
        queryParts.push(`visit_date=lte.${endDate}`);
      }
      if (search && search.trim()) {
        const s = encodeURIComponent(`*${search.trim()}*`);
        queryParts.push(`or=(doctor_name.ilike.${s},chemist_name.ilike.${s},employee_name.ilike.${s})`);
      }

      const queryString = queryParts.join('&');
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/visits?${queryString}`, {
        method: 'GET',
        headers: {
          ...this.getHeaders(),
          Prefer: 'count=exact',
        },
      });

      if (!res.ok) {
        throw new Error(`Visits fetch error: ${res.status}`);
      }

      const contentRange = res.headers.get('content-range');
      let totalCount = 0;
      if (contentRange) {
        const parts = contentRange.split('/');
        if (parts[1]) totalCount = parseInt(parts[1], 10) || 0;
      }

      const raw = await res.json();
      if (!totalCount) totalCount = raw.length;

      return { records: raw, totalCount };
    } catch (err) {
      console.warn('[SupabaseService] fetchVisitsPaginated error:', err);
      return { records: [], totalCount: 0 };
    }
  }

  public static async fetchVisitsSummary(options: {
    employeeId?: string;
    customerType?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
  } = {}): Promise<{ total: number; doctorCalls: number; chemistCalls: number; verifiedCount: number; totalPob: number }> {
    if (!this.isConnected()) {
      return { total: 0, doctorCalls: 0, chemistCalls: 0, verifiedCount: 0, totalPob: 0 };
    }
    try {
      const queryParts: string[] = ['select=customer_type,chemist_id,is_geofence_verified,pob_amount'];
      if (options.employeeId && options.employeeId !== 'ALL') {
        queryParts.push(`employee_id=eq.${encodeURIComponent(options.employeeId)}`);
      }
      if (options.customerType && options.customerType !== 'ALL') {
        queryParts.push(`customer_type=eq.${encodeURIComponent(options.customerType)}`);
      }
      if (options.status && options.status !== 'ALL') {
        queryParts.push(`status=eq.${encodeURIComponent(options.status)}`);
      }
      if (options.startDate) queryParts.push(`visit_date=gte.${options.startDate}`);
      if (options.endDate) queryParts.push(`visit_date=lte.${options.endDate}`);
      if (options.search && options.search.trim()) {
        const s = encodeURIComponent(`*${options.search.trim()}*`);
        queryParts.push(`or=(doctor_name.ilike.${s},chemist_name.ilike.${s},employee_name.ilike.${s})`);
      }

      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/visits?${queryParts.join('&')}`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      if (!res.ok) {
        return { total: 0, doctorCalls: 0, chemistCalls: 0, verifiedCount: 0, totalPob: 0 };
      }
      const rows = await res.json();
      if (!Array.isArray(rows)) {
        return { total: 0, doctorCalls: 0, chemistCalls: 0, verifiedCount: 0, totalPob: 0 };
      }
      let doctorCalls = 0;
      let chemistCalls = 0;
      let verifiedCount = 0;
      let totalPob = 0;
      rows.forEach((v: any) => {
        if (v.customer_type === 'CHEMIST' || v.chemist_id) chemistCalls++;
        else doctorCalls++;
        if (v.is_geofence_verified) verifiedCount++;
        if (v.pob_amount) totalPob += Number(v.pob_amount) || 0;
      });
      return { total: rows.length, doctorCalls, chemistCalls, verifiedCount, totalPob };
    } catch {
      return { total: 0, doctorCalls: 0, chemistCalls: 0, verifiedCount: 0, totalPob: 0 };
    }
  }

  // 4. USERS & EMPLOYEES
  // ==========================================

  public static async fetchUsers(): Promise<User[]> {
    if (!this.isConnected()) return [];
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/employees?order=employee_code.asc`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      if (!res.ok) {
        throw new Error(`Supabase error: ${res.status}`);
      }
      const raw = await res.json();
      return raw.map((e: any) => ({
        id: e.id,
        name: e.name,
        email: e.email || `${e.employee_code?.toLowerCase()}@nlcl.in`,
        role: (e.employee_code === 'NLCL-0001' ? 'DIRECTOR' : (e.employee_code === 'NLCL-0002' ? 'HR_MANAGER' : (e.role || 'MEDICAL_REP'))) as UserRole,
        phone: e.phone,
        employeeCode: e.employee_code,
        territoryId: e.active_route_id || 'route-cachar-01',
        territoryName: (e.territory || e.headquarter || 'Silchar').replace(/\bTripura\b/g, 'Agartala, Dharmanagar'),
        isActive: Boolean(e.is_active ?? true),
        password: e.pin || '1234',
        companyId: 'comp-01',
        companyName: 'New Life Care Laboratories Pvt. Ltd.',
      }));
    } catch (err) {
      console.warn('[SupabaseService] fetchUsers error:', err);
      return [];
    }
  }

  public static subscribeUsers(onUpdate: (users: User[]) => void): () => void {
    if (!this.isConnected()) return () => {};
    this.fetchUsers().then(onUpdate).catch(() => {});
    const interval = setInterval(async () => {
      const users = await this.fetchUsers();
      if (users.length > 0) onUpdate(users);
    }, 30000);
    return () => clearInterval(interval);
  }

  public static async saveUser(user: User): Promise<void> {
    if (!this.isConnected()) return;
    try {
      const payload = {
        id: user.id,
        employee_code: user.employeeCode,
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone,
        pin: user.password || '1234',
        territory: user.territoryName,
        headquarter: user.territoryName,
        assigned_route_ids: [user.territoryId || 'route-cachar-01'],
        active_route_id: user.territoryId || 'route-cachar-01',
        is_active: user.isActive,
        updated_at: new Date().toISOString(),
      };

      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/employees`, {
        method: 'POST',
        headers: { ...this.getHeaders(), Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        if (res.status === 401) AdminAnnouncementService.clearSession();
        throw new Error(`Unable to save employee (HTTP ${res.status}).`);
      }
    } catch (err) {
      console.warn('[SupabaseService] saveUser error:', err);
    }
  }

  public static async updateUser(id: string, updates: Partial<User>): Promise<void> {
    if (!this.isConnected()) return;
    try {
      const payload: any = { updated_at: new Date().toISOString() };
      if (updates.name !== undefined) payload.name = updates.name;
      if (updates.email !== undefined) payload.email = updates.email;
      if (updates.role !== undefined) payload.role = updates.role;
      if (updates.phone !== undefined) payload.phone = updates.phone;
      if (updates.password !== undefined) payload.pin = updates.password;
      if (updates.employeeCode !== undefined) payload.employee_code = updates.employeeCode;
      if (updates.territoryName !== undefined) {
        payload.territory = updates.territoryName;
        payload.headquarter = updates.territoryName;
      }
      if (updates.isActive !== undefined) payload.is_active = updates.isActive;

      await fetch(`${SUPABASE_CONFIG.url}/rest/v1/employees?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: this.getHeaders(),
        body: JSON.stringify(payload),
      });
    } catch (err) {
      console.warn('[SupabaseService] updateUser error:', err);
    }
  }

  public static async deleteUser(id: string): Promise<void> {
    if (!this.isConnected()) return;
    try {
      await fetch(`${SUPABASE_CONFIG.url}/rest/v1/employees?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: this.getHeaders(),
      });
    } catch (err) {
      console.warn('[SupabaseService] deleteUser error:', err);
    }
  }

  // ==========================================
  // 5. TERRITORIES
  // ==========================================



  public static subscribeTerritories(onUpdate: (territories: Territory[]) => void): () => void {
    if (!this.isConnected()) return () => {};
    this.fetchTerritories().then(t => {
      if (Array.isArray(t) && t.length > 0) onUpdate(t);
    }).catch(() => {});
    const interval = setInterval(async () => {
      const t = await this.fetchTerritories();
      if (Array.isArray(t) && t.length > 0) onUpdate(t);
    }, 60000);
    return () => clearInterval(interval);
  }

  public static async saveTerritory(terr: Territory): Promise<void> {}
  public static async updateTerritory(id: string, updates: Partial<Territory>): Promise<void> {}
  public static async deleteTerritory(id: string): Promise<void> {}

  // ==========================================
  // 6. DCR LOGS & FIELD VISITS
  // ==========================================

  public static async fetchDCRLogs(): Promise<DCRRecord[]> {
    if (!this.isConnected()) return [];
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/visits?order=timestamp.desc`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      if (!res.ok) return [];
      const raw = await res.json();
      return raw.map((v: any) => ({
        id: v.id,
        userId: v.employee_id || 'usr-mr-0002',
        userName: v.employee_name || 'Medical Representative',
        date: v.visit_date || (v.timestamp ? v.timestamp.split('T')[0] : new Date().toISOString().split('T')[0]),
        doctorOrChemistId: v.doctor_id || '',
        clientType: 'DOCTOR' as const,
        clientName: v.doctor_name || 'Physician',
        visitType: 'PLANNED' as const,
        checkInTime: v.timestamp ? new Date(v.timestamp).toLocaleTimeString() : '10:00 AM',
        checkInLocation: {
          latitude: v.latitude || 24.8146,
          longitude: v.longitude || 92.8037,
          accuracyMeters: v.distance_meters || 10,
        },
        isGeofenceVerified: Boolean(v.is_geofence_verified),
        distanceFromClinicMeters: v.distance_meters || 0,
        productsDiscussed: [],
        samplesGiven: [],
        status: (v.status === 'APPROVED' ? 'APPROVED' : v.status === 'REJECTED' ? 'REJECTED' : 'SUBMITTED') as 'SUBMITTED' | 'APPROVED' | 'REJECTED',
      }));
    } catch (err) {
      console.warn('[SupabaseService] fetchDCRLogs error:', err);
      return [];
    }
  }

  public static subscribeDCRLogs(onUpdate: (logs: DCRRecord[]) => void): () => void {
    if (!this.isConnected()) return () => {};
    this.fetchDCRLogs().then(onUpdate).catch(() => {});
    const interval = setInterval(async () => {
      const logs = await this.fetchDCRLogs();
      if (logs.length > 0) onUpdate(logs);
    }, 30000);
    return () => clearInterval(interval);
  }

  public static async saveDCRLog(log: DCRRecord): Promise<void> {
    if (!this.isConnected()) return;
    try {
      const payload = {
        id: log.id,
        doctor_id: log.doctorOrChemistId,
        doctor_name: log.clientName,
        employee_id: log.userId || 'usr-mr-0002',
        employee_name: log.userName || 'Medical Representative',
        district: 'Cachar',
        visit_date: log.date,
        timestamp: new Date().toISOString(),
        status: log.status || 'SUBMITTED',
        latitude: log.checkInLocation?.latitude || 24.8146,
        longitude: log.checkInLocation?.longitude || 92.8037,
        is_geofence_verified: Boolean(log.isGeofenceVerified),
        distance_meters: log.distanceFromClinicMeters || 0,
      };

      await fetch(`${SUPABASE_CONFIG.url}/rest/v1/visits`, {
        method: 'POST',
        headers: { ...this.getHeaders(), Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      console.warn('[SupabaseService] saveDCRLog error:', err);
    }
  }

  // ==========================================
  // 7. DOCTOR DELETION REQUESTS
  // ==========================================

  public static async fetchDeletionRequests(): Promise<DoctorDeletionRequest[]> {
    if (!this.isConnected()) return [];
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/doctor_deletion_requests?order=requested_at.desc`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      if (!res.ok) return [];
      const raw = await res.json();
      return raw.map((r: any) => ({
        id: r.id,
        doctorId: r.doctor_id,
        doctorName: r.doctor_name,
        reason: r.reason,
        requestedBy: r.requested_by_name || r.requested_by_employee_id,
        requestedAt: r.requested_at || r.created_at,
        status: r.status,
        reviewedBy: r.reviewed_by,
        reviewedAt: r.reviewed_at,
        reviewComment: r.review_comment,
      }));
    } catch (err) {
      console.warn('[SupabaseService] fetchDeletionRequests error:', err);
      return [];
    }
  }

  public static subscribeDeletionRequests(onUpdate: (requests: DoctorDeletionRequest[]) => void): () => void {
    if (!this.isConnected()) return () => {};
    this.fetchDeletionRequests().then(onUpdate).catch(() => {});
    const interval = setInterval(async () => {
      const reqs = await this.fetchDeletionRequests();
      onUpdate(reqs);
    }, 30000);
    return () => clearInterval(interval);
  }

  // ==========================================
  // 8. MASS SYNC
  // ==========================================

  public static async syncAllLocalToCloud(data: {
    doctors: Doctor[];
    chemists: Chemist[];
    products: Product[];
    users: User[];
    companies: Company[];
    territories: Territory[];
    dcrLogs: DCRRecord[];
  }): Promise<{ success: boolean; message: string }> {
    if (!this.isConnected()) {
      return { success: false, message: 'Supabase Database is not configured.' };
    }

    try {
      for (const d of data.doctors) {
        await this.saveDoctor(d);
      }
      for (const c of data.chemists) {
        await this.saveChemist(c);
      }
      for (const u of data.users) {
        await this.saveUser(u);
      }

      return {
        success: true,
        message: `Successfully synchronized ${data.doctors.length} Doctors, ${data.chemists.length} Firms/Chemists, and ${data.users.length} Users with Supabase Database!`,
      };
    } catch (err: any) {
      return {
        success: false,
        message: `Supabase sync error: ${err?.message || 'Failed to upload records'}`,
      };
    }
  }

  // ==========================================
  // 9. ROLE PERMISSIONS & AUDIT LOGS
  // ==========================================

  public static async fetchRolePermissions(): Promise<any[]> {
    if (!this.isConnected()) return [];
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/role_permissions?order=created_at.asc`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      if (res.ok) {
        return await res.json();
      }
    } catch (err) {
      console.warn('[SupabaseService] fetchRolePermissions error:', err);
    }
    return [];
  }

  public static async saveRolePermission(perm: {
    id: string;
    role: string;
    can_punch_attendance: boolean;
    can_view_all_telemetry: boolean;
    can_request_live_location: boolean;
    can_approve_late_login: boolean;
    can_approve_tour_reschedule: boolean;
    can_delete_doctors: boolean;
    can_approve_doctor_deletion: boolean;
    can_book_pob: boolean;
    can_view_mis_reports: boolean;
    can_manage_territories: boolean;
    description?: string;
  }): Promise<boolean> {
    if (!this.isConnected()) return false;
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/role_permissions`, {
        method: 'POST',
        headers: {
          ...this.getHeaders(),
          Prefer: 'resolution=merge-duplicates',
        },
        body: JSON.stringify({
          ...perm,
          updated_at: new Date().toISOString(),
        }),
      });
      return res.ok;
    } catch (err) {
      console.warn('[SupabaseService] saveRolePermission error:', err);
      return false;
    }
  }

  public static async fetchSystemAuditLogs(limit: number = 100): Promise<any[]> {
    if (!this.isConnected()) return [];
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/system_audit_logs?order=recorded_at.desc&limit=${limit}`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      if (res.ok) {
        return await res.json();
      }
    } catch (err) {
      console.warn('[SupabaseService] fetchSystemAuditLogs error:', err);
    }
    return [];
  }

  // ==========================================
  // 8. LIVE LOCATION TELEMETRY
  // ==========================================

  public static async fetchLocationTelemetryWithCount(
    limit: number = 100,
    employeeId?: string
  ): Promise<{ logs: LocationTelemetryPoint[]; totalCount: number }> {
    if (!this.isConnected()) return { logs: [], totalCount: 0 };
    try {
      let url = `${SUPABASE_CONFIG.url}/rest/v1/location_telemetry?order=recorded_at.desc&limit=${limit}`;
      if (employeeId && employeeId !== 'ALL') {
        url += `&employee_id=eq.${encodeURIComponent(employeeId)}`;
      }
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          ...this.getHeaders(),
          Prefer: 'count=exact',
        },
      });
      if (!res.ok) {
        if (res.status === 401) AdminAnnouncementService.clearSession();
        throw new Error(`Unable to load live telemetry (HTTP ${res.status}).`);
      }
      const raw = await res.json();
      const logs: LocationTelemetryPoint[] = Array.isArray(raw)
        ? raw.map((r: any) => ({
            id: r.id,
            userId: r.employee_id || r.user_id || '',
            userName: r.employee_id || 'Field Rep',
            userRole: 'MEDICAL_REP' as UserRole,
            territoryName: r.source || 'Live GPS Telemetry',
            latitude: Number(r.latitude),
            longitude: Number(r.longitude),
            accuracyMeters: Number(r.accuracy_meters || 0),
            speedKmh: Math.round(Number(r.speed_mps || 0) * 3.6),
            batteryPercentage: Number(r.battery_percentage ?? 0),
            isMockLocation: false,
            isCharging: false,
            capturedAt: r.recorded_at || r.received_at || new Date().toISOString(),
            activityStatus: Number(r.speed_mps || 0) > 0.5 ? 'IN_TRANSIT' : 'IDLE',
          }))
        : [];

      const contentRange = res.headers.get('content-range');
      let totalCount = logs.length;
      if (contentRange) {
        const parts = contentRange.split('/');
        if (parts.length > 1 && parts[1] !== '*') {
          const parsed = parseInt(parts[1], 10);
          if (Number.isFinite(parsed)) totalCount = parsed;
        }
      }

      return { logs, totalCount };
    } catch (err) {
      console.warn('[SupabaseService] fetchLocationTelemetry error:', err);
      throw err instanceof Error ? err : new Error('Unable to load live telemetry.');
    }
  }

  public static async fetchLocationTelemetry(limit: number = 100, employeeId?: string): Promise<LocationTelemetryPoint[]> {
    const { logs } = await this.fetchLocationTelemetryWithCount(limit, employeeId);
    return logs;
  }

  public static async fetchTodayTelemetryCountIST(): Promise<number | null> {
    if (!this.isConnected() || !AdminAnnouncementService.getAccessToken()) return null;
    try {
      const todayIst = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
      const startIso = `${todayIst}T00:00:00+05:30`;
      const res = await fetch(
        `${SUPABASE_CONFIG.url}/rest/v1/location_telemetry?select=id&recorded_at=gte.${encodeURIComponent(startIso)}&limit=1`,
        {
          method: 'GET',
          headers: {
            ...this.getHeaders(),
            Prefer: 'count=exact',
          },
        }
      );
      if (!res.ok) return null;
      const contentRange = res.headers.get('content-range');
      if (contentRange) {
        const parts = contentRange.split('/');
        if (parts.length > 1 && parts[1] !== '*') {
          const parsed = parseInt(parts[1], 10);
          if (Number.isFinite(parsed)) return parsed;
        }
      }
      const raw = await res.json();
      return Array.isArray(raw) ? raw.length : 0;
    } catch {
      return null;
    }
  }

  public static subscribeLocationTelemetry(onUpdate: (logs: LocationTelemetryPoint[]) => void): () => void {
    this.fetchLocationTelemetry(100)
      .then((rows) => onUpdate(rows))
      .catch(() => {});
    const interval = setInterval(() => {
      this.fetchLocationTelemetry(100)
        .then((rows) => onUpdate(rows))
        .catch(() => {});
    }, 30000);
    return () => clearInterval(interval);
  }

  // ==========================================
  // 9. TOUR PLANS (MTP)
  // ==========================================

  public static async fetchTourPlans(): Promise<TourPlanItem[]> {
    if (!this.isConnected()) return [];
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/tour_plans?order=date.desc`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      if (!res.ok) return [];
      const raw = await res.json();
      if (!Array.isArray(raw)) return [];
      return raw.map((tp: any) => {
        const rawStatus = String(tp.status || 'Pending').toUpperCase();
        const status: TourPlanItem['status'] =
          rawStatus === 'APPROVED'
            ? 'APPROVED'
            : rawStatus === 'REJECTED'
            ? 'REJECTED'
            : 'PENDING_APPROVAL';
        return {
          id: tp.id,
          userId: tp.employee_id || tp.employee_code || '',
          userName: tp.employee_name || tp.employee_code || 'Field Rep',
          date: tp.date || '',
          territoryId: tp.route_id || '',
          territoryName: tp.city || 'Division Beat',
          routeTitle: tp.notes || `${tp.city || 'Field'} (${tp.route_type || 'HQ'})`,
          plannedDoctorsCount: Number(tp.target_doctor_calls || 0),
          plannedChemistsCount: Number(tp.target_chemist_calls || 0),
          doctorIds: [],
          chemistIds: [],
          status,
          approvalComments: tp.rejection_reason || undefined,
        };
      });
    } catch (err) {
      console.warn('[SupabaseService] fetchTourPlans error:', err);
      return [];
    }
  }

  public static subscribeTourPlans(onUpdate: (plans: TourPlanItem[]) => void): () => void {
    this.fetchTourPlans()
      .then((rows) => onUpdate(rows))
      .catch(() => {});
    return () => {};
  }

  public static async updateTourPlanStatus(
    id: string,
    newStatus: 'APPROVED' | 'REJECTED',
    comments?: string,
    reviewedBy?: string
  ): Promise<boolean> {
    if (!this.isConnected()) return false;
    try {
      const dbStatus = newStatus === 'APPROVED' ? 'Approved' : 'Rejected';
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/tour_plans?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: this.getHeaders(),
        body: JSON.stringify({
          status: dbStatus,
          reviewed_by: reviewedBy || 'Admin',
          reviewed_at: new Date().toISOString(),
          rejection_reason: newStatus === 'REJECTED' ? comments || null : null,
          updated_at: new Date().toISOString(),
        }),
      });
      return res.ok;
    } catch (err) {
      console.warn('[SupabaseService] updateTourPlanStatus error:', err);
      return false;
    }
  }

  // ==========================================
  // 10. EXPENSES (TA/DA)
  // ==========================================

  public static async fetchExpenses(): Promise<ExpenseClaim[]> {
    if (!this.isConnected()) return [];
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/expenses?order=date.desc`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      if (!res.ok) {
        if (res.status === 401) AdminAnnouncementService.clearSession();
        throw new Error(`Unable to load expenses (HTTP ${res.status}).`);
      }
      const raw = await res.json();
      if (!Array.isArray(raw)) return [];
      return raw.map((e: any) => {
        const st = String(e.status || 'Pending').toUpperCase();
        return {
          id: e.id,
          claimNumber: e.id,
          userId: e.employee_id || e.employee_code || '',
          userName: e.employee_name || e.employee_code || 'Representative',
          territoryName: e.route || 'Field Beat',
          date: e.date || '',
          totalDistanceKm: Number(e.distance_km || 0),
          ratePerKm: Number(e.distance_km) > 0 ? Number(e.ta_amount || 0) / Number(e.distance_km) : 3.5,
          mileageAmount: Number(e.ta_amount || 0),
          dailyAllowance: Number(e.da_amount || 0),
          otherExpensesTotal: Number(e.hotel_amount || 0) + Number(e.misc_amount || 0),
          grandTotal: Number(e.total_amount || 0),
          items: [
            {
              id: `${e.id}-ta`,
              category: 'TRAVEL_KM_RATE',
              description: `Route TA (${e.distance_km || 0} km)`,
              amount: Number(e.ta_amount || 0),
              verifiedKm: Number(e.distance_km || 0),
            },
            {
              id: `${e.id}-da`,
              category: 'DAILY_ALLOWANCE',
              description: 'Daily Allowance',
              amount: Number(e.da_amount || 0),
            },
          ],
          status: st === 'APPROVED' ? 'APPROVED' : st === 'REJECTED' ? 'REJECTED' : 'SUBMITTED',
          managerComments: e.admin_remark || undefined,
        };
      });
    } catch (err) {
      console.warn('[SupabaseService] fetchExpenses error:', err);
      throw err instanceof Error ? err : new Error('Unable to load expenses.');
    }
  }

  public static async createExpense(claim: ExpenseClaim, employeeCode: string): Promise<boolean> {
    if (!this.isConnected()) return false;
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/expenses`, {
        method: 'POST',
        headers: { ...this.getHeaders(), Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify({
          id: claim.id,
          employee_id: claim.userId,
          employee_code: employeeCode || claim.userId,
          employee_name: claim.userName,
          date: claim.date,
          route: claim.territoryName || 'Field Beat',
          distance_km: Math.round(claim.totalDistanceKm || 0),
          ta_amount: claim.mileageAmount || 0,
          da_amount: claim.dailyAllowance || 0,
          hotel_amount: 0,
          misc_amount: claim.otherExpensesTotal || 0,
          total_amount: claim.grandTotal || 0,
          status: 'Pending',
          updated_at: new Date().toISOString(),
        }),
      });
      return res.ok;
    } catch (err) {
      console.warn('[SupabaseService] createExpense error:', err);
      return false;
    }
  }

  public static async updateExpenseStatus(id: string, status: 'Approved' | 'Rejected', remark?: string): Promise<boolean> {
    if (!this.isConnected()) return false;
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/expenses?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: this.getHeaders(),
        body: JSON.stringify({
          status,
          admin_remark: remark || null,
          updated_at: new Date().toISOString(),
        }),
      });
      return res.ok;
    } catch (err) {
      console.warn('[SupabaseService] updateExpenseStatus error:', err);
      return false;
    }
  }

  // ==========================================
  // 11. ORDERS (POB)
  // ==========================================

  public static async fetchOrders(): Promise<POBOrder[]> {
    if (!this.isConnected()) return [];
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/orders?order=created_at.desc`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      if (!res.ok) {
        if (res.status === 401) AdminAnnouncementService.clearSession();
        throw new Error(`Unable to load orders (HTTP ${res.status}).`);
      }
      const raw = await res.json();
      if (!Array.isArray(raw)) return [];
      return raw.map((o: any) => ({
        id: o.id,
        orderNumber: o.order_number || o.id,
        userId: o.employee_id || '',
        userName: o.employee_name || 'Representative',
        chemistOrStockistId: o.buyer_id || '',
        buyerName: o.buyer_name || 'Buyer',
        buyerType: (o.buyer_type === 'STOCKIST' ? 'STOCKIST' : 'CHEMIST') as 'CHEMIST' | 'STOCKIST',
        territoryName: o.territory || '',
        orderDate: o.order_date || '',
        expectedDeliveryDate: o.order_date || '',
        items: Array.isArray(o.items) ? o.items : [],
        subTotal: Number(o.sub_total || 0),
        gstAmount: Number(o.gst_amount || 0),
        grandTotal: Number(o.grand_total || 0),
        status: 'BOOKED',
      }));
    } catch (err) {
      console.warn('[SupabaseService] fetchOrders error:', err);
      throw err instanceof Error ? err : new Error('Unable to load orders.');
    }
  }

  public static async createOrder(order: POBOrder): Promise<boolean> {
    if (!this.isConnected()) return false;
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/orders`, {
        method: 'POST',
        headers: { ...this.getHeaders(), Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify({
          id: order.id,
          order_number: order.orderNumber,
          employee_id: order.userId,
          employee_name: order.userName,
          buyer_type: order.buyerType,
          buyer_id: order.chemistOrStockistId,
          buyer_name: order.buyerName,
          territory: order.territoryName || 'Assam',
          order_date: order.orderDate,
          sub_total: order.subTotal,
          gst_amount: order.gstAmount,
          grand_total: order.grandTotal,
          items: order.items,
          sync_status: 'SYNCED',
          updated_at: new Date().toISOString(),
        }),
      });
      return res.ok;
    } catch (err) {
      console.warn('[SupabaseService] createOrder error:', err);
      return false;
    }
  }
}

// Backward compatibility alias so existing components don't break during transition
export { SupabaseService as FirestoreService };
