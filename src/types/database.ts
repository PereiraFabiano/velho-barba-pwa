// Tipos do banco — espelham supabase/schema.sql.
// Para regenerar a partir do projeto: npx supabase gen types typescript --project-id <id> > src/types/database.ts

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

type Timestamp = string // ISO 8601 (timestamptz)
type DateString = string // AAAA-MM-DD (date)
/** amanha_manha: enviado à tarde (amanhã até 12:59) · hoje_tarde: enviado de manhã (hoje a partir das 13:00) */
export type TurnoLembrete = 'amanha_manha' | 'hoje_tarde'

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: '12'
  }
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string
          auth_user_id: string | null
          nome_completo: string
          telefone: string | null
          email: string | null
          role: Database['public']['Enums']['user_role']
          invite_token: string | null
          ativo: boolean
          created_at: Timestamp
        }
        Insert: {
          id?: string
          auth_user_id?: string | null
          nome_completo: string
          telefone?: string | null
          email?: string | null
          role?: Database['public']['Enums']['user_role']
          invite_token?: string | null
          ativo?: boolean
          created_at?: Timestamp
        }
        Update: Partial<Database['public']['Tables']['profiles']['Insert']>
        Relationships: []
      }
      services: {
        Row: {
          id: string
          nome: string
          duracao_minutos: number
          preco_avulso_centavos: number
          ativo: boolean
          created_at: Timestamp
        }
        Insert: {
          id?: string
          nome: string
          duracao_minutos?: number
          preco_avulso_centavos?: number
          ativo?: boolean
          created_at?: Timestamp
        }
        Update: Partial<Database['public']['Tables']['services']['Insert']>
        Relationships: []
      }
      package_templates: {
        Row: {
          id: string
          nome: string
          descricao: string | null
          preco_centavos: number
          tem_validade: boolean
          validade_dias: number | null
          ativo: boolean
          created_at: Timestamp
        }
        Insert: {
          id?: string
          nome: string
          descricao?: string | null
          preco_centavos: number
          tem_validade?: boolean
          validade_dias?: number | null
          ativo?: boolean
          created_at?: Timestamp
        }
        Update: Partial<Database['public']['Tables']['package_templates']['Insert']>
        Relationships: []
      }
      package_template_items: {
        Row: {
          id: string
          template_id: string
          service_id: string
          quantidade: number
        }
        Insert: {
          id?: string
          template_id: string
          service_id: string
          quantidade: number
        }
        Update: Partial<Database['public']['Tables']['package_template_items']['Insert']>
        Relationships: [
          {
            foreignKeyName: 'package_template_items_template_id_fkey'
            columns: ['template_id']
            isOneToOne: false
            referencedRelation: 'package_templates'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'package_template_items_service_id_fkey'
            columns: ['service_id']
            isOneToOne: false
            referencedRelation: 'services'
            referencedColumns: ['id']
          },
        ]
      }
      client_packages: {
        Row: {
          id: string
          client_id: string
          template_id: string | null
          nome_pacote_snapshot: string
          data_pagamento: DateString
          data_vencimento: DateString | null
          /** Não legível pela API (privilégio por coluna) — use valores_pacotes / painel_financeiro. */
          valor_pago_centavos: number
          forma_pagamento: Database['public']['Enums']['forma_pagamento']
          status: Database['public']['Enums']['status_pacote']
          registrado_por: string | null
          created_at: Timestamp
        }
        Insert: {
          id?: string
          client_id: string
          template_id?: string | null
          nome_pacote_snapshot: string
          data_pagamento?: DateString
          data_vencimento?: DateString | null
          valor_pago_centavos: number
          forma_pagamento: Database['public']['Enums']['forma_pagamento']
          status?: Database['public']['Enums']['status_pacote']
          registrado_por?: string | null
          created_at?: Timestamp
        }
        Update: Partial<Database['public']['Tables']['client_packages']['Insert']>
        Relationships: [
          {
            foreignKeyName: 'client_packages_client_id_fkey'
            columns: ['client_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'client_packages_template_id_fkey'
            columns: ['template_id']
            isOneToOne: false
            referencedRelation: 'package_templates'
            referencedColumns: ['id']
          },
        ]
      }
      client_package_credits: {
        Row: {
          id: string
          client_package_id: string
          service_id: string
          quantidade_total: number
          quantidade_usada: number
          quantidade_reservada: number
        }
        Insert: {
          id?: string
          client_package_id: string
          service_id: string
          quantidade_total: number
          quantidade_usada?: number
          quantidade_reservada?: number
        }
        Update: Partial<Database['public']['Tables']['client_package_credits']['Insert']>
        Relationships: [
          {
            foreignKeyName: 'client_package_credits_client_package_id_fkey'
            columns: ['client_package_id']
            isOneToOne: false
            referencedRelation: 'client_packages'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'client_package_credits_service_id_fkey'
            columns: ['service_id']
            isOneToOne: false
            referencedRelation: 'services'
            referencedColumns: ['id']
          },
        ]
      }
      appointments: {
        Row: {
          id: string
          client_id: string
          barber_id: string
          service_id: string
          client_package_id: string | null
          data_hora_inicio: Timestamp
          data_hora_fim: Timestamp
          status: Database['public']['Enums']['status_agendamento']
          tipo: Database['public']['Enums']['tipo_agendamento']
          observacao: string | null
          created_at: Timestamp
          criado_por: string | null
          status_alterado_por: string | null
          status_alterado_em: Timestamp | null
          /** Não legível pela API (privilégio por coluna) — use caixa_extrato / valores_agendamentos_abertos. */
          valor_centavos: number | null
          /** Não legível pela API — preço de tabela congelado no agendamento do avulso. */
          preco_tabela_centavos: number | null
          /** Não legível pela API — valor efetivamente cobrado na conclusão do avulso. */
          valor_cobrado_centavos: number | null
          /** avulso concluído para pagar depois (o valor está em tab_entries) */
          na_caderneta: boolean
          /** Não legível pela API — chave do link /confirmar/[token] (sai só por lembretes_turno). */
          confirmation_token: string
          /** o cliente confirmou pelo link do lembrete (o status continua 'agendado') */
          confirmed_at: Timestamp | null
          /** lembrete já enviado (painel ou cron); nulo = pendente */
          reminder_sent_at: Timestamp | null
          /** Não legível pela API — forma de pagamento informada na conclusão do avulso. */
          forma_pagamento: Database['public']['Enums']['forma_pagamento'] | null
        }
        Insert: {
          id?: string
          client_id: string
          barber_id: string
          service_id: string
          client_package_id?: string | null
          data_hora_inicio: Timestamp
          data_hora_fim: Timestamp
          status?: Database['public']['Enums']['status_agendamento']
          tipo: Database['public']['Enums']['tipo_agendamento']
          observacao?: string | null
          created_at?: Timestamp
          criado_por?: string | null
          status_alterado_por?: string | null
          status_alterado_em?: Timestamp | null
          valor_centavos?: number | null
          preco_tabela_centavos?: number | null
          valor_cobrado_centavos?: number | null
          forma_pagamento?: Database['public']['Enums']['forma_pagamento'] | null
          confirmation_token?: string
          confirmed_at?: Timestamp | null
          reminder_sent_at?: Timestamp | null
        }
        Update: Partial<Database['public']['Tables']['appointments']['Insert']>
        Relationships: [
          {
            foreignKeyName: 'appointments_client_id_fkey'
            columns: ['client_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'appointments_barber_id_fkey'
            columns: ['barber_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'appointments_service_id_fkey'
            columns: ['service_id']
            isOneToOne: false
            referencedRelation: 'services'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'appointments_client_package_id_fkey'
            columns: ['client_package_id']
            isOneToOne: false
            referencedRelation: 'client_packages'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'appointments_criado_por_fkey'
            columns: ['criado_por']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'appointments_status_alterado_por_fkey'
            columns: ['status_alterado_por']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      barber_hours: {
        Row: {
          id: string
          barber_id: string
          /** 0 = domingo ... 6 = sábado */
          dia_semana: number
          hora_abertura: string // HH:MM:SS
          hora_fechamento: string
          almoco_inicio: string | null
          almoco_fim: string | null
          ativo: boolean
          created_at: Timestamp
        }
        Insert: {
          id?: string
          barber_id: string
          dia_semana: number
          hora_abertura: string
          hora_fechamento: string
          almoco_inicio?: string | null
          almoco_fim?: string | null
          ativo?: boolean
          created_at?: Timestamp
        }
        Update: Partial<Database['public']['Tables']['barber_hours']['Insert']>
        Relationships: [
          {
            foreignKeyName: 'barber_hours_barber_id_fkey'
            columns: ['barber_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      schedule_blocks: {
        Row: {
          id: string
          /** null = barbearia inteira */
          barber_id: string | null
          inicio: Timestamp
          fim: Timestamp
          motivo: string
          criado_por: string | null
          created_at: Timestamp
        }
        Insert: {
          id?: string
          barber_id?: string | null
          inicio: Timestamp
          fim: Timestamp
          motivo: string
          criado_por?: string | null
          created_at?: Timestamp
        }
        Update: Partial<Database['public']['Tables']['schedule_blocks']['Insert']>
        Relationships: [
          {
            foreignKeyName: 'schedule_blocks_barber_id_fkey'
            columns: ['barber_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'schedule_blocks_criado_por_fkey'
            columns: ['criado_por']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      feriados_nacionais_carga: {
        // Registro da carga de feriados em schedule_blocks (só leitura pela API, equipe)
        Row: { data: DateString; nome: string; carregado_em: Timestamp }
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: []
      }
      package_usage_logs: {
        Row: {
          id: string
          client_package_id: string
          service_id: string
          barber_id: string | null
          appointment_id: string | null
          tipo_movimentacao: Database['public']['Enums']['tipo_movimentacao']
          quantidade: number
          data_hora: Timestamp
          observacao: string | null
          registrado_por: string | null
          request_id: string | null
          estorno_de: string | null
        }
        // Escrita só via RPC (registrar_atendimento, estornar_lancamento, vender_pacote) e triggers
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never } // append-only
        Relationships: [
          {
            foreignKeyName: 'package_usage_logs_client_package_id_fkey'
            columns: ['client_package_id']
            isOneToOne: false
            referencedRelation: 'client_packages'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'package_usage_logs_service_id_fkey'
            columns: ['service_id']
            isOneToOne: false
            referencedRelation: 'services'
            referencedColumns: ['id']
          },
        ]
      }
      products: {
        Row: {
          id: string
          nome: string
          categoria: Database['public']['Enums']['categoria_produto']
          preco_centavos: number
          ativo: boolean
          created_at: Timestamp
          updated_at: Timestamp
        }
        Insert: {
          id?: string
          nome: string
          categoria: Database['public']['Enums']['categoria_produto']
          preco_centavos: number
          ativo?: boolean
        }
        Update: Partial<Database['public']['Tables']['products']['Insert']>
        Relationships: []
      }
      product_sales: {
        // Só admin lê; escrita só via RPC vender_produtos
        Row: {
          id: string
          client_id: string | null
          data_hora: Timestamp
          desconto_centavos: number
          valor_total_centavos: number
          forma_pagamento: Database['public']['Enums']['forma_pagamento']
          registrado_por: string | null
          request_id: string
        }
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: []
      }
      product_sale_items: {
        Row: {
          id: string
          sale_id: string
          product_id: string
          descricao: string
          categoria: Database['public']['Enums']['categoria_produto']
          quantidade: number
          preco_tabela_centavos: number
          valor_unitario_centavos: number
        }
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: [
          {
            foreignKeyName: 'product_sale_items_sale_id_fkey'
            columns: ['sale_id']
            isOneToOne: false
            referencedRelation: 'product_sales'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'product_sale_items_product_id_fkey'
            columns: ['product_id']
            isOneToOne: false
            referencedRelation: 'products'
            referencedColumns: ['id']
          },
        ]
      }
      tab_entries: {
        // Caderneta. Escrita só via RPC (lancar_caderneta, finalizar_agendamento, receber_caderneta, excluir_lancamento_caderneta)
        Row: {
          id: string
          client_id: string
          tipo: Database['public']['Enums']['tipo_item_caderneta']
          service_id: string | null
          product_id: string | null
          appointment_id: string | null
          barber_id: string | null
          descricao: string
          quantidade: number
          valor_unitario_centavos: number
          valor_total_centavos: number
          /** quanto já foi coberto por pagamentos (saldo = total - abatido) */
          valor_abatido_centavos: number
          status: Database['public']['Enums']['status_caderneta']
          data_hora: Timestamp
          registrado_por: string | null
          request_id: string | null
          created_at: Timestamp
        }
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: [
          {
            foreignKeyName: 'tab_entries_client_id_fkey'
            columns: ['client_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      tab_payments: {
        // O próprio cliente e o admin leem; escrita só via RPC receber_caderneta
        Row: {
          id: string
          client_id: string
          valor_pago_centavos: number
          desconto_centavos: number
          forma_pagamento: Database['public']['Enums']['forma_pagamento']
          data_pagamento: DateString
          recebido_por: string | null
          request_id: string
          created_at: Timestamp
        }
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: [
          {
            foreignKeyName: 'tab_payments_client_id_fkey'
            columns: ['client_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      expenses: {
        // Saídas do caixa: só o admin lê e escreve (RLS)
        Row: {
          id: string
          description: string
          category: CategoriaDespesa
          /** centavos */
          amount: number
          expense_date: DateString
          payment_method: FormaPagamentoDespesa
          barber_id: string | null
          notes: string | null
          created_at: Timestamp
        }
        Insert: {
          id?: string
          description: string
          category: CategoriaDespesa
          amount: number
          expense_date?: DateString
          payment_method: FormaPagamentoDespesa
          barber_id?: string | null
          notes?: string | null
          created_at?: Timestamp
        }
        Update: Partial<Database['public']['Tables']['expenses']['Insert']>
        Relationships: [
          {
            foreignKeyName: 'expenses_barber_id_fkey'
            columns: ['barber_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
    }
    Views: { [_ in never]: never }
    Functions: {
      app_profile_id: { Args: never; Returns: string }
      app_role: { Args: never; Returns: Database['public']['Enums']['user_role'] }
      is_staff: { Args: never; Returns: boolean }
      is_admin: { Args: never; Returns: boolean }
      hoje_sp: { Args: never; Returns: DateString }
      normalizar_telefone: { Args: { p_telefone: string }; Returns: string }
      consultar_convite: { Args: { p_token: string }; Returns: { primeiro_nome: string }[] }
      aceitar_convite: { Args: { p_token: string }; Returns: string }
      garantir_meu_perfil: { Args: never; Returns: Database['public']['Tables']['profiles']['Row'] }
      listar_barbeiros: { Args: never; Returns: { id: string; nome_completo: string; atende: boolean }[] }
      vender_pacote: {
        Args: {
          p_client_id: string
          p_valor_pago_centavos: number
          p_forma_pagamento: Database['public']['Enums']['forma_pagamento']
          p_template_id?: string | null
          p_nome_pacote?: string | null
          p_itens?: Json | null
          p_validade_dias?: number | null
          p_data_pagamento?: DateString | null
          p_data_vencimento?: DateString | null
          p_sem_validade?: boolean
          p_usados?: Json | null
        }
        Returns: string
      }
      salvar_modelo_pacote: {
        Args: {
          p_id: string | null
          p_nome: string
          p_descricao: string | null
          p_preco_centavos: number
          p_validade_dias: number | null
          p_itens: Json
        }
        Returns: string
      }
      registrar_atendimento: {
        Args: { p_client_package_id: string; p_service_id: string; p_request_id: string; p_observacao?: string | null }
        Returns: string
      }
      estornar_lancamento: { Args: { p_log_id: string; p_motivo: string }; Returns: string }
      historico_servicos: {
        Args: { p_client_id: string; p_limite?: number }
        Returns: {
          id: string
          tipo: Database['public']['Enums']['tipo_movimentacao'] | 'avulso'
          data_hora: Timestamp
          servico: string
          barbeiro: string | null
          quantidade: number
          pacote: string | null
          client_package_id: string | null
          observacao: string | null
          estornado: boolean
          estorno_de: string | null
        }[]
      }
      horarios_disponiveis: {
        Args: { p_service_id: string; p_data_inicio: DateString; p_data_fim: DateString; p_barber_id?: string | null }
        Returns: { data: DateString; inicio: Timestamp; fim: Timestamp; barber_id: string }[]
      }
      agendar_horario: {
        Args: {
          p_service_id: string
          p_inicio: Timestamp
          p_barber_id?: string | null
          p_modo?: 'auto' | 'pacote' | 'avulso'
          p_client_id?: string | null
          p_observacao?: string | null
          /** só equipe: valor combinado do avulso (nulo = preço de tabela) */
          p_valor_centavos?: number | null
        }
        Returns: string
      }
      cancelar_agendamento: { Args: { p_appointment_id: string }; Returns: undefined }
      desbloquear_dia: {
        /** p_data nulo = bloqueio inteiro; p_barber_id = abre só a agenda desse barbeiro */
        Args: { p_block_id: string; p_data?: DateString | null; p_barber_id?: string | null }
        Returns: undefined
      }
      finalizar_agendamento: {
        Args: {
          p_appointment_id: string
          p_status: Database['public']['Enums']['status_agendamento']
          /** só avulso concluído (nulo = valor combinado) */
          p_valor_cobrado_centavos?: number | null
          p_forma_pagamento?: Database['public']['Enums']['forma_pagamento'] | null
          /** avulso: lança o valor na caderneta do cliente (pagar depois) em vez do caixa */
          p_na_caderneta?: boolean
        }
        Returns: undefined
      }
      remover_produto: { Args: { p_product_id: string }; Returns: 'excluido' | 'desativado' }
      vender_produtos: {
        Args: {
          /** [{ product_id, quantidade, valor_unitario_centavos? }] */
          p_itens: Json
          p_forma_pagamento: Database['public']['Enums']['forma_pagamento']
          p_request_id: string
          p_client_id?: string | null
          p_desconto_centavos?: number
        }
        Returns: string
      }
      lancar_caderneta: {
        Args: {
          p_client_id: string
          /** [{ product_id | service_id, quantidade, valor_unitario_centavos? }] */
          p_itens: Json
          p_request_id: string
          p_barber_id?: string | null
          p_appointment_id?: string | null
        }
        Returns: number
      }
      receber_caderneta: {
        Args: {
          p_client_id: string
          p_valor_centavos: number
          p_forma_pagamento: Database['public']['Enums']['forma_pagamento']
          p_request_id: string
          p_desconto_centavos?: number
          /** nulo = hoje */
          p_data_pagamento?: DateString | null
        }
        Returns: string
      }
      excluir_lancamento_caderneta: { Args: { p_entry_id: string }; Returns: undefined }
      caderneta_a_receber: {
        Args: never
        Returns: {
          client_id: string
          nome: string
          telefone: string | null
          saldo_centavos: number
          itens: number
          /** consumo em aberto mais antigo */
          desde: DateString
        }[]
      }
      resumo_mes_caixa: {
        Args: { p_ano: number; p_mes: number }
        Returns: { data: DateString; entradas: number; total_centavos: number }[]
      }
      valores_agendamentos_abertos: {
        Args: { p_ids: string[] }
        Returns: { id: string; valor_centavos: number; preco_tabela_centavos: number }[]
      }
      remover_servico: { Args: { p_service_id: string }; Returns: 'excluido' | 'desativado' }
      caixa_extrato: {
        Args: { p_inicio: DateString; p_fim: DateString }
        Returns: {
          id: string
          origem: Database['public']['Enums']['origem_caixa']
          data: DateString
          momento: Timestamp
          cliente: string
          descricao: string
          profissional: string | null
          forma_pagamento: Database['public']['Enums']['forma_pagamento'] | null
          valor_centavos: number
          valor_tabela_centavos: number | null
        }[]
      }
      caixa_resumo: {
        Args: { p_inicio: DateString; p_fim: DateString }
        Returns: {
          origem: Database['public']['Enums']['origem_caixa']
          forma_pagamento: Database['public']['Enums']['forma_pagamento'] | null
          quantidade: number
          total_centavos: number
          total_tabela_centavos: number
        }[]
      }
      desempenho_cadeiras: {
        Args: { p_inicio: DateString; p_fim: DateString }
        Returns: {
          barber_id: string
          nome: string
          minutos_trabalhados: number
          minutos_capacidade: number
          atendimentos: number
          pacote: number
          avulso: number
          por_servico: { servico: string; quantidade: number; pacote: number; avulso: number }[]
        }[]
      }
      /** Admin: agendamentos ativos do turno (inclui enviados/confirmados, para mostrar o status). */
      lembretes_turno: { Args: { p_turno: TurnoLembrete }; Returns: {
          id: string
          data_hora_inicio: Timestamp
          data_hora_fim: Timestamp
          client_id: string
          cliente_nome: string
          telefone: string | null
          servico: string
          barber_id: string
          barbeiro_nome: string
          confirmation_token: string
          confirmed_at: Timestamp | null
          reminder_sent_at: Timestamp | null
        }[] }
      /** Cron (service_role): mesma janela, com instante de referência opcional. */
      lembretes_janela: { Args: { p_turno: TurnoLembrete; p_agora?: Timestamp }; Returns: {
          id: string
          data_hora_inicio: Timestamp
          data_hora_fim: Timestamp
          client_id: string
          cliente_nome: string
          telefone: string | null
          servico: string
          barber_id: string
          barbeiro_nome: string
          confirmation_token: string
          confirmed_at: Timestamp | null
          reminder_sent_at: Timestamp | null
        }[] }
      marcar_lembrete_enviado: { Args: { p_appointment_id: string }; Returns: undefined }
      /** Cron: true = reservado agora (ninguém enviou ainda) */
      reservar_lembrete: { Args: { p_appointment_id: string }; Returns: boolean }
      liberar_lembrete: { Args: { p_appointment_id: string }; Returns: undefined }
      /** Página pública /confirmar/[token] (anon) */
      consultar_confirmacao: {
        Args: { p_token: string }
        Returns: {
          primeiro_nome: string
          servico: string
          barbeiro: string
          data_hora_inicio: Timestamp
          data_hora_fim: Timestamp
          status: Database['public']['Enums']['status_agendamento']
          confirmed_at: Timestamp | null
          pode_cancelar: boolean
        }[]
      }
      responder_confirmacao: { Args: { p_token: string; p_acao: 'confirmar' | 'cancelar' }; Returns: undefined }
      resumo_mes_agenda: {
        Args: { p_ano: number; p_mes: number; p_barber_id?: string | null }
        Returns: {
          data: DateString
          status: 'bloqueado' | 'lotado' | 'livre'
          horarios_livres: number
          agendamentos: number
          motivo: string | null
        }[]
      }
      resumo_mes_cliente: {
        /** p_barber_id nulo = sem preferência */
        Args: { p_ano: number; p_mes: number; p_service_id: string; p_barber_id?: string | null }
        Returns: { data: DateString; status: 'disponivel' | 'lotado' | 'bloqueado' }[]
      }
      expirar_pacotes_vencidos: { Args: never; Returns: number }
      painel_financeiro: {
        Args: { p_inicio: DateString; p_fim: DateString }
        Returns: {
          receita_pacotes_centavos: number
          pacotes_vendidos: number
          receita_avulsos_centavos: number
          avulsos_concluidos: number
          pacotes_por_forma: { [forma in Database['public']['Enums']['forma_pagamento']]?: { quantidade: number; total_centavos: number } }
          receita_produtos_centavos: number
          vendas_produtos: number
          receita_cadernetas_centavos: number
          cadernetas_recebidas: number
        }[]
      }
      valores_pacotes: { Args: { p_client_id: string }; Returns: { id: string; valor_pago_centavos: number }[] }
      observacoes_agendamentos: { Args: { p_ids: string[] }; Returns: { id: string; observacao: string }[] }
    }
    Enums: {
      user_role: 'client' | 'barber' | 'admin'
      forma_pagamento: 'pix' | 'dinheiro' | 'cartao_credito' | 'cartao_debito'
      status_pacote: 'ativo' | 'expirado' | 'concluido'
      tipo_movimentacao: 'consumo' | 'estorno' | 'migracao_inicial'
      status_agendamento: 'agendado' | 'concluido' | 'cancelado' | 'nao_compareceu'
      tipo_agendamento: 'pacote' | 'avulso'
      categoria_produto: 'produto' | 'bebida'
      tipo_item_caderneta: 'servico' | 'produto' | 'bebida'
      status_caderneta: 'em_aberto' | 'quitado'
      /** não é enum no banco: valores de texto devolvidos por caixa_extrato / caixa_resumo */
      origem_caixa: 'avulso' | 'pacote' | 'produto' | 'caderneta'
    }
    CompositeTypes: { [_ in never]: never }
  }
}

type PublicSchema = Database['public']

export type Tables<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Row']
export type TablesInsert<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Insert']
export type TablesUpdate<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Update']
export type Enums<T extends keyof PublicSchema['Enums']> = PublicSchema['Enums'][T]

export type Profile = Tables<'profiles'>
export type UserRole = Enums<'user_role'>
export type FormaPagamento = Enums<'forma_pagamento'>
export type StatusPacote = Enums<'status_pacote'>
export type StatusAgendamento = Enums<'status_agendamento'>
export type TipoAgendamento = Enums<'tipo_agendamento'>
/** Texto com CHECK no banco (expenses.category). */
export type CategoriaDespesa = 'aluguel' | 'insumos' | 'pagamento_barbeiros' | 'contas_fixas' | 'outros'
/** Texto com CHECK no banco (expenses.payment_method). */
export type FormaPagamentoDespesa = 'pix' | 'dinheiro' | 'cartao'
export type CategoriaProduto = Enums<'categoria_produto'>
export type HorarioLivre = PublicSchema['Functions']['horarios_disponiveis']['Returns'][number]
export type ItemHistorico = PublicSchema['Functions']['historico_servicos']['Returns'][number]
export type EntradaCaixa = PublicSchema['Functions']['caixa_extrato']['Returns'][number]
export type DiaResumoAgenda = PublicSchema['Functions']['resumo_mes_agenda']['Returns'][number]
export type DiaResumoCaixa = PublicSchema['Functions']['resumo_mes_caixa']['Returns'][number]
export type DiaCalendarioCliente = PublicSchema['Functions']['resumo_mes_cliente']['Returns'][number]
