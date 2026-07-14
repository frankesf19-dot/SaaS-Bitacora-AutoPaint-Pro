export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

/**
 * Tipos del esquema public de Supabase (mantenidos a mano; alinear con migraciones SQL).
 * Regenerar con CLI cuando el proyecto esté vinculado:
 *   npx supabase gen types typescript --project-id <PROJECT_ID> --schema public > lib/supabase/database.types.ts
 */
export type UserRole =
  | "DISTRIBUIDOR"
  | "GERENTE"
  | "ADMINISTRADOR"
  | "BITACORISTA"
  | "PINTOR"
  | "VISOR"
export type InventoryUnit = "ml" | "g" | "pzas" | "rollos"
export type JobOrderStatus = "draft" | "active" | "completed" | "cancelled"
export type JobOrderType = "NORMAL" | "RETRABAJO" | "CORTESIA"
export type PieceWorkMode = "internal" | "external" | "both" | "fading"
export type InventoryMovementDirection = "in" | "out"
export type PurchaseOrderStatus = "Pendiente" | "Enviado" | "Recibido"
export type EvidenceType = "before" | "after"

export interface Database {
  public: {
    Tables: {
      organizations: {
        Row: {
          id: string
          name: string
          slug: string
          contact_email: string | null
          phone: string | null
          custom_name: string | null
          primary_color: string | null
          settings: Json
          is_active: boolean
          created_at: string
          updated_at: string
        }
        Insert: Partial<Database["public"]["Tables"]["organizations"]["Row"]> & {
          name: string
          slug: string
        }
        Update: Partial<Database["public"]["Tables"]["organizations"]["Row"]>
      }
      workshops: {
        Row: {
          id: string
          organization_id: string
          name: string
          code: string
          city_label: string | null
          address: string | null
          efficiency_score: number | null
          is_active: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          organization_id: string
          name: string
          code: string
          city_label?: string | null
          address?: string | null
          efficiency_score?: number | null
          is_active?: boolean
        }
        Update: Partial<Database["public"]["Tables"]["workshops"]["Row"]>
      }
      profiles: {
        Row: {
          id: string
          organization_id: string
          workshop_id: string | null
          role: UserRole
          display_name: string
          email: string
          avatar_url: string | null
          is_active: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id: string
          organization_id: string
          display_name: string
          email: string
          role?: UserRole
          workshop_id?: string | null
        }
        Update: Partial<Database["public"]["Tables"]["profiles"]["Row"]>
      }
      inventory_items: {
        Row: {
          id: string
          organization_id: string
          workshop_id: string
          product_code: string | null
          name: string
          category: string
          quantity: number
          unit: InventoryUnit
          min_stock: number
          cost_per_unit: number
          supplier: string
          created_at: string
          updated_at: string
        }
        Insert: {
          organization_id: string
          workshop_id: string
          name: string
          category?: string
          quantity?: number
          unit: InventoryUnit
          min_stock?: number
          cost_per_unit?: number
          supplier?: string
          product_code?: string | null
        }
        Update: Partial<Database["public"]["Tables"]["inventory_items"]["Row"]>
      }
      inventory_movements: {
        Row: {
          id: string
          organization_id: string
          workshop_id: string
          inventory_item_id: string
          job_order_id: string | null
          direction: InventoryMovementDirection
          quantity: number
          unit: InventoryUnit
          reason: string | null
          created_by: string | null
          created_at: string
        }
        Insert: {
          organization_id: string
          workshop_id: string
          inventory_item_id: string
          direction: InventoryMovementDirection
          quantity: number
          unit: InventoryUnit
          job_order_id?: string | null
          reason?: string | null
          created_by?: string | null
        }
        Update: Partial<Database["public"]["Tables"]["inventory_movements"]["Row"]>
      }
      paint_formulas: {
        Row: {
          id: string
          organization_id: string
          workshop_id: string | null
          name: string
          client_code: string
          assembler_code: string
          assembler: string
          automobile: string
          year: string
          color: string
          notes: string
          base_weight: number
          is_active: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          organization_id: string
          name: string
          workshop_id?: string | null
          client_code?: string
          assembler_code?: string
          assembler?: string
          automobile?: string
          year?: string
          color?: string
          notes?: string
          base_weight?: number
        }
        Update: Partial<Database["public"]["Tables"]["paint_formulas"]["Row"]>
      }
      formula_components: {
        Row: {
          id: string
          organization_id: string
          formula_id: string
          inventory_item_id: string | null
          product_code: string
          description: string
          unit: InventoryUnit
          base_qty: number
          cost_per_unit: number
          sort_order: number
          created_at: string
          updated_at: string
        }
        Insert: {
          organization_id: string
          formula_id: string
          product_code: string
          description: string
          unit: InventoryUnit
          base_qty: number
          cost_per_unit?: number
          sort_order?: number
          inventory_item_id?: string | null
        }
        Update: Partial<Database["public"]["Tables"]["formula_components"]["Row"]>
      }
      job_orders: {
        Row: {
          id: string
          organization_id: string
          workshop_id: string
          order_num: string
          status: JobOrderStatus
          assigned_to: string | null
          client: string
          piramide: string
          ot_type: JobOrderType
          service_source: string
          advisor_consultant: string
          brand: string
          line: string
          year: string
          vin: string | null
          plates: string
          color_code: string
          color_name: string
          painter: string
          tone_variant: string | null
          vehicle_size: string
          vehicle_label: string | null
          formula_id: string | null
          formula_name: string | null
          formula_code: string | null
          target_weight: number
          real_prepared: number
          suggested_price: number
          snapshot: Json | null
          draft_wizard: Json | null
          confirmed_at: string | null
          cancelled_at: string | null
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          organization_id: string
          workshop_id: string
          order_num: string
          status?: JobOrderStatus
          assigned_to?: string | null
          client?: string
          piramide?: string
          ot_type?: JobOrderType
          service_source?: string
          advisor_consultant?: string
          brand?: string
          line?: string
          year?: string
          vin?: string | null
          plates?: string
          color_code?: string
          color_name?: string
          painter?: string
          tone_variant?: string | null
          vehicle_size?: string
          vehicle_label?: string | null
          formula_id?: string | null
          formula_name?: string | null
          formula_code?: string | null
          target_weight?: number
          real_prepared?: number
          suggested_price?: number
          snapshot?: Json | null
          draft_wizard?: Json | null
          created_by?: string | null
        }
        Update: Partial<Database["public"]["Tables"]["job_orders"]["Row"]>
      }
      job_order_pieces: {
        Row: {
          id: string
          organization_id: string
          job_order_id: string
          label: string
          quantity: number
          mode: PieceWorkMode
          sort_order: number
          created_at: string
        }
        Insert: {
          organization_id: string
          job_order_id: string
          label: string
          quantity?: number
          mode?: PieceWorkMode
          sort_order?: number
        }
        Update: Partial<Database["public"]["Tables"]["job_order_pieces"]["Row"]>
      }
      job_order_mix_lines: {
        Row: {
          id: string
          organization_id: string
          job_order_id: string
          product_code: string
          description: string
          unit: InventoryUnit
          cost_per_unit: number
          theoretical_qty: number
          actual_qty: number | null
          sort_order: number
          created_at: string
        }
        Insert: {
          organization_id: string
          job_order_id: string
          product_code: string
          description: string
          unit: InventoryUnit
          cost_per_unit?: number
          theoretical_qty?: number
          actual_qty?: number | null
          sort_order?: number
        }
        Update: Partial<Database["public"]["Tables"]["job_order_mix_lines"]["Row"]>
      }
      job_order_processives: {
        Row: {
          id: string
          organization_id: string
          job_order_id: string
          inventory_item_id: string | null
          name: string
          qty: number
          unit: InventoryUnit
          cost_per_unit: number
          sort_order: number
          created_at: string
        }
        Insert: {
          organization_id: string
          job_order_id: string
          name: string
          unit: InventoryUnit
          qty?: number
          cost_per_unit?: number
          inventory_item_id?: string | null
          sort_order?: number
        }
        Update: Partial<Database["public"]["Tables"]["job_order_processives"]["Row"]>
      }
      waste_logs: {
        Row: {
          id: string
          organization_id: string
          workshop_id: string
          job_order_id: string
          order_num: string
          formula_id: string | null
          theoretical: number
          real_amount: number
          waste_amount: number
          reason: string
          created_by: string | null
          created_at: string
        }
        Insert: {
          organization_id: string
          workshop_id: string
          job_order_id: string
          order_num: string
          theoretical: number
          real_amount: number
          waste_amount: number
          formula_id?: string | null
          reason?: string
          created_by?: string | null
        }
        Update: Partial<Database["public"]["Tables"]["waste_logs"]["Row"]>
      }
      purchase_orders: {
        Row: {
          id: string
          organization_id: string
          workshop_id: string
          supplier: string
          product: string
          quantity: number
          unit: InventoryUnit
          status: PurchaseOrderStatus
          eta: string | null
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          organization_id: string
          workshop_id: string
          supplier: string
          product: string
          quantity: number
          unit: InventoryUnit
          status?: PurchaseOrderStatus
          eta?: string | null
          created_by?: string | null
        }
        Update: Partial<Database["public"]["Tables"]["purchase_orders"]["Row"]>
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: {
      user_role: UserRole
      inventory_unit: InventoryUnit
      job_order_status: JobOrderStatus
      piece_work_mode: PieceWorkMode
      inventory_movement_direction: InventoryMovementDirection
      purchase_order_status: PurchaseOrderStatus
      evidence_type: EvidenceType
    }
  }
}
