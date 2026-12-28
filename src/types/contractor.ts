export type ContractorStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'REVISION_REQUIRED'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'SUSPENDED'
  | 'EXPIRED';

export type AdminRole =
  | 'PROCUREMENT'
  | 'TECHNICAL_REVIEWER'
  | 'FINANCE_REVIEWER'
  | 'APPROVER'
  | 'SUPER_ADMIN';

export type MemberRole = 'CONTRACTOR_OWNER' | 'CONTRACTOR_STAFF';

export type DocumentType =
  | 'AKTA_PENDIRIAN'
  | 'AKTA_PERUBAHAN'
  | 'SK_KEMENKUMHAM'
  | 'NIB'
  | 'NPWP'
  | 'SBU'
  | 'SKK_TENAGA_AHLI'
  | 'LAPORAN_KEUANGAN'
  | 'PENGALAMAN_PROYEK'
  | 'DAFTAR_PERALATAN'
  | 'DAFTAR_TENAGA_AHLI'
  | 'REFERENSI_BANK'
  | 'DOKUMEN_PENDUKUNG';

export type DocumentVerificationStatus =
  | 'PENDING'
  | 'VERIFIED'
  | 'REVISION_REQUIRED'
  | 'REJECTED';

export type ReviewStage =
  | 'ADMINISTRATIVE'
  | 'TECHNICAL'
  | 'FINANCIAL'
  | 'FINAL_APPROVAL';

export interface ContractorCategory {
  id: string;
  code: string;
  name: string;
  description: string | null;
  required_document_types: DocumentType[];
  sort_order: number;
  is_active: boolean;
}

export interface ContractorScope {
  id: string;
  code: string;
  name: string;
  description: string | null;
  sort_order: number;
  is_active: boolean;
}

export interface ContractorCompany {
  id: string;
  application_number: string | null;
  registration_number: string | null;
  category_id: string | null;
  company_name: string;
  legal_entity_type: string;
  nib: string | null;
  npwp: string | null;
  address: string | null;
  city: string | null;
  province: string | null;
  postal_code: string | null;
  website: string | null;
  established_date: string | null;
  director_name: string | null;
  pic_name: string;
  pic_position: string | null;
  pic_email: string;
  pic_phone: string;
  description: string | null;
  status: ContractorStatus;
  current_step: number;
  profile_locked: boolean;
  data_truth_confirmed: boolean;
  data_truth_confirmed_at: string | null;
  submitted_at: string | null;
  administrative_reviewed_at: string | null;
  technical_evaluated_at: string | null;
  financial_evaluated_at: string | null;
  approved_at: string | null;
  valid_until: string | null;
  approved_by: string | null;
  assigned_reviewer_id: string | null;
  rejection_reason: string | null;
  suspension_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface ContractorFinancialProfile {
  company_id: string;
  capital_amount: number;
  financial_capacity: number;
  max_contract_experience: number;
  currency: string;
  bank_name: string | null;
  bank_branch: string | null;
  bank_reference_number: string | null;
  bank_reference_date: string | null;
  audited_year: number | null;
  annual_revenue: number;
  financial_notes: string | null;
  updated_at?: string;
}

export interface ContractorDocument {
  id: string;
  company_id: string;
  document_type: DocumentType;
  document_title: string | null;
  storage_bucket: string;
  storage_path: string;
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
  version_number: number;
  is_current: boolean;
  replaced_document_id: string | null;
  issue_date: string | null;
  expiry_date: string | null;
  verification_status: DocumentVerificationStatus;
  reviewer_notes: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ContractorReview {
  id: string;
  company_id: string;
  review_stage: ReviewStage;
  reviewer_id: string;
  reviewer_role: AdminRole;
  decision: string;
  score: number | null;
  criteria_scores: Record<string, number>;
  notes: string | null;
  risk_level: 'LOW' | 'MEDIUM' | 'HIGH' | null;
  reviewed_at: string;
}

export interface ContractorStatusHistory {
  id: string;
  company_id: string;
  previous_status: string | null;
  new_status: string;
  action: string;
  actor_id: string | null;
  actor_role: string | null;
  is_internal_only: boolean;
  notes: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface ContractorAdmin {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  role: AdminRole;
  department: string | null;
  is_active: boolean;
  created_at: string;
}

export interface ContractorExperience {
  id: string;
  company_id: string;
  project_name: string;
  project_owner: string;
  location: string;
  work_year: number;
  contract_value: number;
  work_type: string;
  company_role: string;
  project_status: string;
  evidence_storage_path: string | null;
  evidence_filename: string | null;
  created_at: string;
}

export interface ContractorEquipment {
  id: string;
  company_id: string;
  equipment_name: string;
  quantity: number;
  unit: string;
  ownership_status: 'OWNED' | 'LEASED' | 'RENTAL';
  capacity: string | null;
  brand_model: string | null;
  year_manufactured: number | null;
  evidence_storage_path: string | null;
  evidence_filename: string | null;
  created_at: string;
}

export interface ContractorPersonnel {
  id: string;
  company_id: string;
  full_name: string;
  position: string;
  expertise: string;
  certificate_number: string | null;
  certificate_expiry: string | null;
  evidence_storage_path: string | null;
  evidence_filename: string | null;
  created_at: string;
}

export interface ContractorNotification {
  id: string;
  recipient_user_id: string;
  company_id: string | null;
  notification_type: string;
  title: string;
  message: string;
  is_read: boolean;
  email_sent: boolean;
  created_at: string;
}

export interface EvaluationSetting {
  id: string;
  setting_key: string;
  setting_label: string;
  weight_percent: number;
  minimum_passing_score: number;
  validity_months: number;
}

export interface AdminDashboardMetrics {
  total_contractors: number;
  new_registrations: number;
  awaiting_verification: number;
  under_evaluation: number;
  revision_required: number;
  pending_approval: number;
  verified_approved: number;
  rejected: number;
  suspended: number;
  expired: number;
  expiring_documents: number;
}

export interface StatusLookupResult {
  found: boolean;
  message?: string;
  company_name?: string;
  application_number?: string | null;
  registration_number?: string | null;
  status?: ContractorStatus;
  current_step?: number;
  submitted_at?: string | null;
  approved_at?: string | null;
  valid_until?: string | null;
}

export type CertificateVerificationStatus =
  | 'VALID'
  | 'EXPIRED'
  | 'SUSPENDED'
  | 'REVOKED'
  | 'SUPERSEDED'
  | 'INVALID';

export interface ContractorCertificate {
  id: string;
  company_id: string;
  certificate_number: string;
  registration_number: string;
  verification_token: string;
  verification_code: string;
  sha256_fingerprint: string;
  company_name_snapshot: string;
  legal_entity_snapshot: string;
  category_name_snapshot: string;
  scope_names_snapshot: string[];
  domicile_snapshot: string | null;
  approved_at_snapshot: string | null;
  valid_until_snapshot: string | null;
  is_active: boolean;
  issued_at: string;
  revoked_at: string | null;
  revocation_reason: string | null;
}

export interface CertificateVerificationResult {
  found: boolean;
  valid: boolean;
  verification_status: CertificateVerificationStatus;
  message?: string;
  integrity_match?: boolean;
  certificate_number?: string;
  registration_number?: string;
  verification_code?: string;
  company_name?: string;
  legal_entity_type?: string;
  category_name?: string;
  scope_names?: string[];
  domicile?: string | null;
  approved_at?: string | null;
  valid_until?: string | null;
  issued_at?: string | null;
  revoked_at?: string | null;
  revocation_reason?: string | null;
  company_status?: ContractorStatus;
  sha256_fingerprint_short?: string;
  verified_at?: string;
}

export type TenderType = 'PUBLIC_TENDER' | 'RFQ';
export type TenderStatus = 'DRAFT' | 'PUBLISHED' | 'CLOSED' | 'AWARDED' | 'CANCELLED';
export type BidStatus = 'SUBMITTED' | 'UNDER_EVALUATION' | 'AWARDED' | 'NOT_SELECTED' | 'WITHDRAWN';

export interface ProcurementTender {
  id: string;
  tender_number: string;
  title: string;
  tender_type: TenderType;
  category_id: string | null;
  location: string | null;
  estimated_budget: number | null;
  submission_deadline: string;
  description: string;
  requirements: string | null;
  status: TenderStatus;
  awarded_company_id: string | null;
  awarded_at: string | null;
  published_at: string | null;
  created_at: string;
}

export interface ProcurementBid {
  id: string;
  tender_id: string;
  company_id: string;
  bid_amount: number;
  currency: string;
  technical_notes: string | null;
  validity_days: number;
  status: BidStatus;
  submitted_at: string;
  company_name?: string;
  registration_number?: string | null;
}

export type BidDocumentType =
  | 'RAB'
  | 'AHSP'
  | 'TIME_SCHEDULE'
  | 'METODE_KERJA'
  | 'LAINNYA';

export interface ProcurementBidDocument {
  id: string;
  tender_id: string;
  bid_id: string | null;
  company_id: string;
  doc_type: BidDocumentType;
  doc_label: string | null;
  storage_bucket: string;
  storage_path: string;
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
  uploaded_by: string | null;
  created_at: string;
  updated_at: string;
}

export type TenderDocumentType =
  | 'RKS'
  | 'BOQ_KOSONG'
  | 'GAMBAR_KERJA'
  | 'LAINNYA';

export interface ProcurementTenderDocument {
  id: string;
  tender_id: string;
  doc_type: TenderDocumentType;
  doc_label: string | null;
  storage_bucket: string;
  storage_path: string;
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
  uploaded_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ContractorWithRelations extends ContractorCompany {
  category_name?: string;
  scope_names?: string[];
  scope_ids?: string[];
  reviewer_name?: string;
}

export type AppRoute =
  | 'landing'
  | 'register'
  | 'login'
  | 'status'
  | 'verify'
  | 'contractor-dashboard'
  | 'contractor-profile'
  | 'contractor-documents'
  | 'contractor-experience'
  | 'contractor-resources'
  | 'contractor-financial'
  | 'contractor-submit'
  | 'contractor-tenders'
  | 'contractor-notifications'
  | 'admin-dashboard'
  | 'admin-contractors'
  | 'admin-detail'
  | 'admin-tenders'
  | 'admin-settings';
