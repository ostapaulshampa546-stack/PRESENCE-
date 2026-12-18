
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "absence_requests": {
                  Row: {
                    "created_at": string,"date_from": string,"date_to": string,"document_path": string | null,"id": string,"kind": Database["public"]['Enums']["request_kind"],"org_id": string,"person_id": string,"reason": string,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"status": Database["public"]['Enums']["request_status"],"submitted_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"date_from": string,"date_to": string,"document_path"?: string | null,"id"?: string,"kind": Database["public"]['Enums']["request_kind"],"org_id": string,"person_id": string,"reason": string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["request_status"],"submitted_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"date_from"?: string,"date_to"?: string,"document_path"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["request_kind"],"org_id"?: string,"person_id"?: string,"reason"?: string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["request_status"],"submitted_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "absence_requests_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "absence_requests_person_id_fkey"
      columns: ["person_id"]
isOneToOne: false
      referencedRelation: "people"
      referencedColumns: ["id"]
    }
                  ]
                },"attendance": {
                  Row: {
                    "check_in": string | null,"check_out": string | null,"created_at": string,"day": string,"early_departure_minutes": number,"id": string,"late_minutes": number,"method": Database["public"]['Enums']["scan_method"] | null,"note": string | null,"org_id": string,"overtime_minutes": number,"person_id": string,"recorded_by": string | null,"schedule_id": string | null,"status": Database["public"]['Enums']["attendance_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "check_in"?: string | null,"check_out"?: string | null,"created_at"?: string,"day": string,"early_departure_minutes"?: number,"id"?: string,"late_minutes"?: number,"method"?: Database["public"]['Enums']["scan_method"] | null,"note"?: string | null,"org_id": string,"overtime_minutes"?: number,"person_id": string,"recorded_by"?: string | null,"schedule_id"?: string | null,"status": Database["public"]['Enums']["attendance_status"],"updated_at"?: string
                  }
                  Update: {
                    "check_in"?: string | null,"check_out"?: string | null,"created_at"?: string,"day"?: string,"early_departure_minutes"?: number,"id"?: string,"late_minutes"?: number,"method"?: Database["public"]['Enums']["scan_method"] | null,"note"?: string | null,"org_id"?: string,"overtime_minutes"?: number,"person_id"?: string,"recorded_by"?: string | null,"schedule_id"?: string | null,"status"?: Database["public"]['Enums']["attendance_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "attendance_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attendance_person_id_fkey"
      columns: ["person_id"]
isOneToOne: false
      referencedRelation: "people"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attendance_schedule_id_fkey"
      columns: ["schedule_id"]
isOneToOne: false
      referencedRelation: "schedules"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_logs": {
                  Row: {
                    "action": string,"actor_id": string | null,"created_at": string,"details": Json | null,"entity": string,"entity_id": string | null,"id": number,"org_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"created_at"?: string,"details"?: Json | null,"entity": string,"entity_id"?: string | null,"id"?: never,"org_id"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"created_at"?: string,"details"?: Json | null,"entity"?: string,"entity_id"?: string | null,"id"?: never,"org_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_logs_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"invitations": {
                  Row: {
                    "accepted_at": string | null,"created_at": string,"email": string,"id": string,"invited_by": string | null,"org_id": string,"person_id": string | null,"role": Database["public"]['Enums']["app_role"],"send_count": number,"send_error": string | null,"sent_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"created_at"?: string,"email": string,"id"?: string,"invited_by"?: string | null,"org_id": string,"person_id"?: string | null,"role": Database["public"]['Enums']["app_role"],"send_count"?: number,"send_error"?: string | null,"sent_at"?: string | null
                  }
                  Update: {
                    "accepted_at"?: string | null,"created_at"?: string,"email"?: string,"id"?: string,"invited_by"?: string | null,"org_id"?: string,"person_id"?: string | null,"role"?: Database["public"]['Enums']["app_role"],"send_count"?: number,"send_error"?: string | null,"sent_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "invitations_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_person_fk"
      columns: ["person_id"]
isOneToOne: false
      referencedRelation: "people"
      referencedColumns: ["id"]
    }
                  ]
                },"memberships": {
                  Row: {
                    "created_at": string,"org_id": string,"role": Database["public"]['Enums']["app_role"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"org_id": string,"role": Database["public"]['Enums']["app_role"],"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"org_id"?: string,"role"?: Database["public"]['Enums']["app_role"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "memberships_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"organizations": {
                  Row: {
                    "academic_year": string | null,"academic_year_end": string | null,"address": string | null,"card_fields": (string)[],"city": string | null,"country": string | null,"created_at": string,"created_by": string | null,"default_end_time": string,"default_start_time": string,"email": string | null,"id": string,"late_tolerance_minutes": number,"logo_path": string | null,"member_limit": number,"min_scan_interval_minutes": number,"name": string,"paid_until": string | null,"phone": string | null,"plan": Database["public"]['Enums']["subscription_plan"],"province": string | null,"subscription_status": string,"timezone": string,"trial_ends_at": string | null,"type": Database["public"]['Enums']["org_type"],"working_days": (number)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "academic_year"?: string | null,"academic_year_end"?: string | null,"address"?: string | null,"card_fields"?: (string)[],"city"?: string | null,"country"?: string | null,"created_at"?: string,"created_by"?: string | null,"default_end_time"?: string,"default_start_time"?: string,"email"?: string | null,"id"?: string,"late_tolerance_minutes"?: number,"logo_path"?: string | null,"member_limit"?: number,"min_scan_interval_minutes"?: number,"name": string,"paid_until"?: string | null,"phone"?: string | null,"plan"?: Database["public"]['Enums']["subscription_plan"],"province"?: string | null,"subscription_status"?: string,"timezone"?: string,"trial_ends_at"?: string | null,"type": Database["public"]['Enums']["org_type"],"working_days"?: (number)[]
                  }
                  Update: {
                    "academic_year"?: string | null,"academic_year_end"?: string | null,"address"?: string | null,"card_fields"?: (string)[],"city"?: string | null,"country"?: string | null,"created_at"?: string,"created_by"?: string | null,"default_end_time"?: string,"default_start_time"?: string,"email"?: string | null,"id"?: string,"late_tolerance_minutes"?: number,"logo_path"?: string | null,"member_limit"?: number,"min_scan_interval_minutes"?: number,"name"?: string,"paid_until"?: string | null,"phone"?: string | null,"plan"?: Database["public"]['Enums']["subscription_plan"],"province"?: string | null,"subscription_status"?: string,"timezone"?: string,"trial_ends_at"?: string | null,"type"?: Database["public"]['Enums']["org_type"],"working_days"?: (number)[]
                  }
                  Relationships: [
                    
                  ]
                },"people": {
                  Row: {
                    "active": boolean,"address": string | null,"archived_at": string | null,"badge_code": string | null,"birth_date": string | null,"city": string | null,"created_at": string,"email": string | null,"first_name": string,"gender": string | null,"id": string,"job_title": string | null,"kind": Database["public"]['Enums']["person_kind"],"last_name": string,"manager_id": string | null,"matricule": string | null,"middle_name": string | null,"org_id": string,"parent_name": string | null,"parent_phone": string | null,"parent_token": string,"phone": string | null,"photo_path": string | null,"province": string | null,"qr_token": string,"unit_id": string | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"address"?: string | null,"archived_at"?: string | null,"badge_code"?: string | null,"birth_date"?: string | null,"city"?: string | null,"created_at"?: string,"email"?: string | null,"first_name": string,"gender"?: string | null,"id"?: string,"job_title"?: string | null,"kind": Database["public"]['Enums']["person_kind"],"last_name": string,"manager_id"?: string | null,"matricule"?: string | null,"middle_name"?: string | null,"org_id": string,"parent_name"?: string | null,"parent_phone"?: string | null,"parent_token"?: string,"phone"?: string | null,"photo_path"?: string | null,"province"?: string | null,"qr_token"?: string,"unit_id"?: string | null,"user_id"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"address"?: string | null,"archived_at"?: string | null,"badge_code"?: string | null,"birth_date"?: string | null,"city"?: string | null,"created_at"?: string,"email"?: string | null,"first_name"?: string,"gender"?: string | null,"id"?: string,"job_title"?: string | null,"kind"?: Database["public"]['Enums']["person_kind"],"last_name"?: string,"manager_id"?: string | null,"matricule"?: string | null,"middle_name"?: string | null,"org_id"?: string,"parent_name"?: string | null,"parent_phone"?: string | null,"parent_token"?: string,"phone"?: string | null,"photo_path"?: string | null,"province"?: string | null,"qr_token"?: string,"unit_id"?: string | null,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "people_manager_id_fkey"
      columns: ["manager_id"]
isOneToOne: false
      referencedRelation: "people"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "people_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "people_unit_id_fkey"
      columns: ["unit_id"]
isOneToOne: false
      referencedRelation: "units"
      referencedColumns: ["id"]
    }
                  ]
                },"platform_admins": {
                  Row: {
                    "created_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"platform_settings": {
                  Row: {
                    "currency": string,"id": boolean,"monthly_price": number,"payment_instructions": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "currency"?: string,"id"?: boolean,"monthly_price"?: number,"payment_instructions"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "currency"?: string,"id"?: boolean,"monthly_price"?: number,"payment_instructions"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"email": string | null,"full_name": string,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email"?: string | null,"full_name"?: string,"id": string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string | null,"full_name"?: string,"id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"retired_cards": {
                  Row: {
                    "academic_year": string | null,"id": number,"org_id": string,"person_id": string,"qr_token": string,"retired_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "academic_year"?: string | null,"id"?: never,"org_id": string,"person_id": string,"qr_token": string,"retired_at"?: string
                  }
                  Update: {
                    "academic_year"?: string | null,"id"?: never,"org_id"?: string,"person_id"?: string,"qr_token"?: string,"retired_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "retired_cards_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "retired_cards_person_id_fkey"
      columns: ["person_id"]
isOneToOne: false
      referencedRelation: "people"
      referencedColumns: ["id"]
    }
                  ]
                },"scan_events": {
                  Row: {
                    "client_id": string | null,"created_at": string,"device_info": string | null,"id": number,"method": Database["public"]['Enums']["scan_method"],"offline": boolean,"org_id": string,"person_id": string | null,"result": string,"scanned_by": string | null,"scanned_value": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "client_id"?: string | null,"created_at"?: string,"device_info"?: string | null,"id"?: never,"method": Database["public"]['Enums']["scan_method"],"offline"?: boolean,"org_id": string,"person_id"?: string | null,"result": string,"scanned_by"?: string | null,"scanned_value"?: string | null
                  }
                  Update: {
                    "client_id"?: string | null,"created_at"?: string,"device_info"?: string | null,"id"?: never,"method"?: Database["public"]['Enums']["scan_method"],"offline"?: boolean,"org_id"?: string,"person_id"?: string | null,"result"?: string,"scanned_by"?: string | null,"scanned_value"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "scan_events_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "scan_events_person_id_fkey"
      columns: ["person_id"]
isOneToOne: false
      referencedRelation: "people"
      referencedColumns: ["id"]
    }
                  ]
                },"schedules": {
                  Row: {
                    "created_at": string,"end_time": string,"id": string,"instructor_person_id": string | null,"late_tolerance_minutes": number | null,"name": string,"org_id": string,"room": string | null,"start_time": string,"unit_id": string | null,"weekdays": (number)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"end_time": string,"id"?: string,"instructor_person_id"?: string | null,"late_tolerance_minutes"?: number | null,"name": string,"org_id": string,"room"?: string | null,"start_time": string,"unit_id"?: string | null,"weekdays"?: (number)[]
                  }
                  Update: {
                    "created_at"?: string,"end_time"?: string,"id"?: string,"instructor_person_id"?: string | null,"late_tolerance_minutes"?: number | null,"name"?: string,"org_id"?: string,"room"?: string | null,"start_time"?: string,"unit_id"?: string | null,"weekdays"?: (number)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "schedules_instructor_person_id_fkey"
      columns: ["instructor_person_id"]
isOneToOne: false
      referencedRelation: "people"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "schedules_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "schedules_unit_id_fkey"
      columns: ["unit_id"]
isOneToOne: false
      referencedRelation: "units"
      referencedColumns: ["id"]
    }
                  ]
                },"subscription_payments": {
                  Row: {
                    "amount": number,"created_at": string,"currency": string,"id": string,"method": string,"months": number,"note": string | null,"org_id": string,"paid_on": string,"period_end": string,"period_start": string,"recorded_by": string | null,"reference": string | null,"void_reason": string | null,"voided_at": string | null,"voided_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"currency": string,"id"?: string,"method": string,"months": number,"note"?: string | null,"org_id": string,"paid_on"?: string,"period_end": string,"period_start": string,"recorded_by"?: string | null,"reference"?: string | null,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"currency"?: string,"id"?: string,"method"?: string,"months"?: number,"note"?: string | null,"org_id"?: string,"paid_on"?: string,"period_end"?: string,"period_start"?: string,"recorded_by"?: string | null,"reference"?: string | null,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "subscription_payments_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"units": {
                  Row: {
                    "code": string | null,"created_at": string,"id": string,"kind": string,"manager_person_id": string | null,"name": string,"org_id": string,"parent_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code"?: string | null,"created_at"?: string,"id"?: string,"kind": string,"manager_person_id"?: string | null,"name": string,"org_id": string,"parent_id"?: string | null
                  }
                  Update: {
                    "code"?: string | null,"created_at"?: string,"id"?: string,"kind"?: string,"manager_person_id"?: string | null,"name"?: string,"org_id"?: string,"parent_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "units_manager_fk"
      columns: ["manager_person_id"]
isOneToOne: false
      referencedRelation: "people"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "units_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "units_parent_id_fkey"
      columns: ["parent_id"]
isOneToOne: false
      referencedRelation: "units"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_invitations":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"attendance_insights":
{ Args: { "p_from": string,"p_min_absences"?: number,"p_min_lates"?: number,"p_org": string,"p_to": string }; Returns: Json
                           },
"close_day":
{ Args: { "p_day": string,"p_org": string,"p_unit"?: string }; Returns: number
                           },
"create_organization":
{ Args: { "p_address"?: string,"p_email"?: string,"p_name": string,"p_phone"?: string,"p_timezone"?: string,"p_type": Database["public"]['Enums']["org_type"] }; Returns: string
                           },
"dashboard_stats":
{ Args: { "p_day"?: string,"p_org": string,"p_unit"?: string }; Returns: Json
                           },
"effective_subscription_status":
{ Args: { "p_paid_until": string,"p_status": string,"p_trial_ends": string }; Returns: string
                           },
"generate_matricules":
{ Args: { "p_org": string,"p_prefix"?: string,"p_unit"?: string }; Returns: number
                           },
"has_org_role":
{ Args: { "p_org": string,"p_roles"?: (Database["public"]['Enums']["app_role"])[] }; Returns: boolean
                           },
"is_org_manager":
{ Args: { "p_org": string }; Returns: boolean
                           },
"is_org_staff":
{ Args: { "p_org": string }; Returns: boolean
                           },
"is_own_person":
{ Args: { "p_person": string }; Returns: boolean
                           },
"is_super_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"monthly_register":
{ Args: { "p_month": string,"p_org": string,"p_unit"?: string }; Returns: {
              "days": Json,"matricule": string,"name": string,"person_id": string,"unit": string
            }[]
                           },
"org_subscription":
{ Args: { "p_org": string }; Returns: Json
                           },
"org_users":
{ Args: { "p_org": string }; Returns: {
              "created_at": string,"email": string,"full_name": string,"role": Database["public"]['Enums']["app_role"],"user_id": string
            }[]
                           },
"parent_view":
{ Args: { "p_month"?: string,"p_token": string }; Returns: Json
                           },
"platform_overview":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"recompute_paid_until":
{ Args: { "p_org": string }; Returns: string
                           },
"record_scan":
{ Args: { "p_at"?: string,"p_client_id"?: string,"p_device"?: string,"p_method"?: Database["public"]['Enums']["scan_method"],"p_org": string,"p_value": string }; Returns: Json
                           },
"record_subscription_payment":
{ Args: { "p_amount": number,"p_method": string,"p_months": number,"p_note"?: string,"p_org": string,"p_paid_on"?: string,"p_reference"?: string }; Returns: {
              "amount": number,
"created_at": string,
"currency": string,
"id": string,
"method": string,
"months": number,
"note": string | null,
"org_id": string,
"paid_on": string,
"period_end": string,
"period_start": string,
"recorded_by": string | null,
"reference": string | null,
"void_reason": string | null,
"voided_at": string | null,
"voided_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "subscription_payments"
        isOneToOne: true
        isSetofReturn: false
      } },
"refresh_subscription_statuses":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"regenerate_parent_link":
{ Args: { "p_person": string }; Returns: string
                           },
"regenerate_qr":
{ Args: { "p_person": string }; Returns: string
                           },
"set_org_plan":
{ Args: { "p_limit": number,"p_org": string,"p_plan": Database["public"]['Enums']["subscription_plan"],"p_status": string }; Returns: undefined
                           },
"set_platform_settings":
{ Args: { "p_currency": string,"p_monthly_price": number,"p_payment_instructions": string }; Returns: {
              "currency": string,
"id": boolean,
"monthly_price": number,
"payment_instructions": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "platform_settings"
        isOneToOne: true
        isSetofReturn: false
      } },
"start_new_academic_year":
{ Args: { "p_end": string,"p_org": string,"p_year": string }; Returns: Json
                           },
"storage_org":
{ Args: { "p_name": string }; Returns: string
                           },
"void_subscription_payment":
{ Args: { "p_payment": string,"p_reason": string }; Returns: undefined
                           }
          }
          Enums: {
            "app_role": "org_admin"|"director"|"hr_manager"|"teacher"|"professor"|"supervisor"|"employee"|"student"|"pupil","attendance_status": "present"|"late"|"absent"|"excused"|"leave","org_type": "school"|"university"|"company","person_kind": "pupil"|"student"|"teacher"|"professor"|"employee"|"staff","request_kind": "justification"|"leave","request_status": "pending"|"approved"|"rejected","scan_method": "qr"|"matricule"|"badge"|"manual","subscription_plan": "free"|"standard"|"premium"|"enterprise"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "app_role": ["org_admin", "director", "hr_manager", "teacher", "professor", "supervisor", "employee", "student", "pupil"],"attendance_status": ["present", "late", "absent", "excused", "leave"],"org_type": ["school", "university", "company"],"person_kind": ["pupil", "student", "teacher", "professor", "employee", "staff"],"request_kind": ["justification", "leave"],"request_status": ["pending", "approved", "rejected"],"scan_method": ["qr", "matricule", "badge", "manual"],"subscription_plan": ["free", "standard", "premium", "enterprise"]
          }
        }
} as const
