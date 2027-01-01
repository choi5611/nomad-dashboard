// 운영 스키마에서 생성한 파일(Supabase MCP generate_typescript_types = `supabase gen types typescript`) — 손으로 고치지 말고 마이그레이션 뒤 다시 생성
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      account_sanctions: {
        Row: {
          created_at: string
          created_by: string | null
          ends_at: string | null
          id: string
          lifted_at: string | null
          reason: string
          report_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          ends_at?: string | null
          id?: string
          lifted_at?: string | null
          reason: string
          report_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          ends_at?: string | null
          id?: string
          lifted_at?: string | null
          reason?: string
          report_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "account_sanctions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "listed_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "account_sanctions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "account_sanctions_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "reports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "account_sanctions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "listed_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "account_sanctions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      anonymous_message_senders: {
        Row: {
          message_id: string
          room_id: string
          sender_id: string
        }
        ComputedFields: never
        Insert: {
          message_id: string
          room_id: string
          sender_id: string
        }
        Update: {
          message_id?: string
          room_id?: string
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "anonymous_message_senders_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: true
            referencedRelation: "direct_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_rooms: {
        Row: {
          created_at: string
          created_by: string
          description: string | null
          id: string
          is_anonymous: boolean
          is_open: boolean | null
          name: string
          tags: string[] | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          description?: string | null
          id?: string
          is_anonymous: boolean
          is_open?: boolean | null
          name: string
          tags?: string[] | null
        }
        Update: {
          created_at?: string
          created_by?: string
          description?: string | null
          id?: string
          is_anonymous?: boolean
          is_open?: boolean | null
          name?: string
          tags?: string[] | null
        }
        Relationships: []
      }
      cities: {
        Row: {
          aliases: string[]
          country_code: string
          created_at: string | null
          currency_code: string
          discoverer_id: string | null
          display_name: string
          id: string
          is_official: boolean | null
          lat: number
          lng: number
          name: string
          names: NonNullable<Json>
          priority: number | null
          timezone: string
          wikidata_id: string | null
        }
        ComputedFields: never
        Insert: {
          aliases?: string[]
          country_code: string
          created_at?: string | null
          currency_code: string
          discoverer_id?: string | null
          display_name: string
          id?: string
          is_official?: boolean | null
          lat: number
          lng: number
          name: string
          names?: NonNullable<Json>
          priority?: number | null
          timezone: string
          wikidata_id?: string | null
        }
        Update: {
          aliases?: string[]
          country_code?: string
          created_at?: string | null
          currency_code?: string
          discoverer_id?: string | null
          display_name?: string
          id?: string
          is_official?: boolean | null
          lat?: number
          lng?: number
          name?: string
          names?: NonNullable<Json>
          priority?: number | null
          timezone?: string
          wikidata_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cities_discoverer_id_fkey"
            columns: ["discoverer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      comments: {
        Row: {
          author_id: string
          content: string
          created_at: string | null
          edited_at: string | null
          id: string
          parent_id: string | null
          post_id: string
          xp_awarded: number
        }
        ComputedFields: never
        Insert: {
          author_id: string
          content: string
          created_at?: string | null
          edited_at?: string | null
          id?: string
          parent_id?: string | null
          post_id: string
        }
        Update: {
          author_id?: string
          content?: string
          created_at?: string | null
          edited_at?: string | null
          id?: string
          parent_id?: string | null
          post_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "comments_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "searchable_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      direct_messages: {
        Row: {
          content: string
          created_at: string | null
          deleted_at: string | null
          id: string
          is_anonymous: boolean | null
          nickname: string | null
          nickname_code: string | null
          receiver_id: string | null
          room_id: string | null
          sender_id: string | null
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string | null
          deleted_at?: string | null
          id?: string
          is_anonymous?: boolean | null
          nickname?: string | null
          nickname_code?: string | null
          receiver_id?: string | null
          room_id?: string | null
          sender_id?: string | null
        }
        Update: {
          content?: string
          created_at?: string | null
          deleted_at?: string | null
          id?: string
          is_anonymous?: boolean | null
          nickname?: string | null
          nickname_code?: string | null
          receiver_id?: string | null
          room_id?: string | null
          sender_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "direct_messages_receiver_id_fkey"
            columns: ["receiver_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "direct_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      friendships: {
        Row: {
          created_at: string | null
          friend_id: string
          id: string
          status: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          friend_id: string
          id?: string
          status?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          friend_id?: string
          id?: string
          status?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "friendships_friend_id_fkey"
            columns: ["friend_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "friendships_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hidden_chats: {
        Row: {
          hidden_at: string
          partner_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          hidden_at?: string
          partner_id: string
          user_id: string
        }
        Update: {
          hidden_at?: string
          partner_id?: string
          user_id?: string
        }
        Relationships: []
      }
      keep_alive: {
        Row: {
          id: number
          pinged_at: string
        }
        ComputedFields: never
        Insert: {
          id?: number
          pinged_at?: string
        }
        Update: {
          id?: number
          pinged_at?: string
        }
        Relationships: []
      }
      likes: {
        Row: {
          created_at: string | null
          id: string
          post_id: string
          user_id: string
          xp_awarded: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          post_id: string
          user_id: string
          xp_awarded?: number
        }
        Update: {
          created_at?: string | null
          id?: string
          post_id?: string
          user_id?: string
          xp_awarded?: number
        }
        Relationships: [
          {
            foreignKeyName: "likes_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "likes_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "searchable_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "likes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          author_id: string | null
          channel: number
          city_id: string
          content: string
          created_at: string
          deleted_at: string | null
          id: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          channel?: number
          city_id: string
          content: string
          created_at?: string
          deleted_at?: string | null
          id?: string
        }
        Update: {
          author_id?: string | null
          channel?: number
          city_id?: string
          content?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          comment_id: string | null
          created_at: string
          detail: string | null
          id: string
          is_read: boolean
          post_id: string | null
          receiver_id: string
          sender_id: string | null
          type: string
        }
        ComputedFields: never
        Insert: {
          comment_id?: string | null
          created_at?: string
          detail?: string | null
          id?: string
          is_read?: boolean
          post_id?: string | null
          receiver_id: string
          sender_id?: string | null
          type: string
        }
        Update: {
          comment_id?: string | null
          created_at?: string
          detail?: string | null
          id?: string
          is_read?: boolean
          post_id?: string | null
          receiver_id?: string
          sender_id?: string | null
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "searchable_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      posts: {
        Row: {
          author_id: string
          category: string
          city_id: string
          content: string
          created_at: string | null
          edited_at: string | null
          id: string
          image_urls: string[] | null
        }
        ComputedFields: never
        Insert: {
          author_id: string
          category: string
          city_id: string
          content: string
          created_at?: string | null
          edited_at?: string | null
          id?: string
          image_urls?: string[] | null
        }
        Update: {
          author_id?: string
          category?: string
          city_id?: string
          content?: string
          created_at?: string | null
          edited_at?: string | null
          id?: string
          image_urls?: string[] | null
        }
        Relationships: [
          {
            foreignKeyName: "posts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          age_confirmed_at: string | null
          avatar_url: string | null
          badges: Json | null
          bio: string | null
          country_changes: number
          country_code: string | null
          country_since: string | null
          country_uncertain: boolean
          created_at: string
          id: string
          is_private_log: boolean | null
          is_stealth_mode: boolean | null
          is_test: boolean
          locale: string | null
          onboarded_at: string | null
          signup_country: string | null
          terms_accepted_at: string | null
          terms_version: string | null
          updated_at: string | null
          username: string
          username_updated_at: string | null
          xp: number | null
        }
        ComputedFields: never
        Insert: {
          age_confirmed_at?: string | null
          avatar_url?: string | null
          badges?: Json | null
          bio?: string | null
          country_changes?: number
          country_code?: string | null
          country_since?: string | null
          country_uncertain?: boolean
          created_at?: string
          id: string
          is_private_log?: boolean | null
          is_stealth_mode?: boolean | null
          is_test?: boolean
          locale?: string | null
          onboarded_at?: string | null
          signup_country?: string | null
          terms_accepted_at?: string | null
          terms_version?: string | null
          updated_at?: string | null
          username: string
          username_updated_at?: string | null
          xp?: number | null
        }
        Update: {
          age_confirmed_at?: string | null
          avatar_url?: string | null
          badges?: Json | null
          bio?: string | null
          country_changes?: number
          country_code?: string | null
          country_since?: string | null
          country_uncertain?: boolean
          created_at?: string
          id?: string
          is_private_log?: boolean | null
          is_stealth_mode?: boolean | null
          is_test?: boolean
          locale?: string | null
          onboarded_at?: string | null
          signup_country?: string | null
          terms_accepted_at?: string | null
          terms_version?: string | null
          updated_at?: string | null
          username?: string
          username_updated_at?: string | null
          xp?: number | null
        }
        Relationships: []
      }
      reports: {
        Row: {
          created_at: string
          detail: string | null
          id: string
          reason: string
          reporter_id: string | null
          resolution: string | null
          resolved_at: string | null
          resolved_by: string | null
          snapshot: Json | null
          target_id: string
          target_type: string
          target_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: string | null
          id?: string
          reason: string
          reporter_id?: string | null
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          snapshot?: Json | null
          target_id: string
          target_type: string
          target_user_id?: string | null
        }
        Update: {
          created_at?: string
          detail?: string | null
          id?: string
          reason?: string
          reporter_id?: string | null
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          snapshot?: Json | null
          target_id?: string
          target_type?: string
          target_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "listed_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      room_members: {
        Row: {
          created_at: string | null
          custom_name: string | null
          id: string
          joined_at: string
          room_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          custom_name?: string | null
          id?: string
          joined_at?: string
          room_id: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          custom_name?: string | null
          id?: string
          joined_at?: string
          room_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "room_members_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "chat_rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      user_blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
        }
        ComputedFields: never
        Insert: {
          blocked_id: string
          blocker_id?: string
          created_at?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_blocks_blocked_id_fkey"
            columns: ["blocked_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_blocks_blocker_id_fkey"
            columns: ["blocker_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      visits: {
        Row: {
          city_id: string
          created_at: string | null
          id: string
          user_id: string | null
          visited_at: string
        }
        ComputedFields: never
        Insert: {
          city_id: string
          created_at?: string | null
          id?: string
          user_id?: string | null
          visited_at?: string
        }
        Update: {
          city_id?: string
          created_at?: string | null
          id?: string
          user_id?: string | null
          visited_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      listed_profiles: {
        Row: {
          avatar_url: string | null
          country_code: string | null
          id: string | null
          username: string | null
          xp: number | null
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          country_code?: string | null
          id?: string | null
          username?: string | null
          xp?: number | null
        }
        Update: {
          avatar_url?: string | null
          country_code?: string | null
          id?: string | null
          username?: string | null
          xp?: number | null
        }
        Relationships: []
      }
      searchable_posts: {
        Row: {
          author_avatar_url: string | null
          author_country_code: string | null
          author_country_uncertain: boolean | null
          author_id: string | null
          author_username: string | null
          category: string | null
          city_id: string | null
          comments_count: number | null
          content: string | null
          created_at: string | null
          edited_at: string | null
          id: string | null
          image_urls: string[] | null
          likes_count: number | null
          search_blob: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "posts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      admin_handle_report: {
        Args: {
          p_action: string
          p_days?: number
          p_target_id: string
          p_target_type: string
        }
        Returns: undefined
      }
      admin_lift_suspension: { Args: { p_user_id: string }; Returns: undefined }
      admin_city_suggestions: {
        Args: Record<PropertyKey, never>
        Returns: {
          country_code: string
          currency_code: string
          display_name: string
          first_at: string
          id: string
          lat: number
          lng: number
          names: Json
          suggest_count: number
          timezone: string
        }[]
      }
      admin_handle_city_suggestion: {
        Args: { p_approve: boolean; p_id: string; p_link_name?: string; p_name_en?: string; p_name_ko?: string }
        Returns: undefined
      }
      admin_open_reports: {
        Args: Record<PropertyKey, never>
        Returns: {
          details: string[]
          first_at: string
          last_at: string
          reasons: string[]
          report_count: number
          snapshot: Json
          target_id: string
          target_suspended: boolean
          target_type: string
          target_user_id: string
          target_username: string
        }[]
      }
      admin_suspensions: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          ends_at: string
          reason: string
          user_id: string
          username: string
        }[]
      }
      avatar_url_ok: { Args: { uid: string; url: string }; Returns: boolean }
      can_see_group_message: {
        Args: { rid: string; sent_at: string }
        Returns: boolean
      }
      city_activity: {
        Args: Record<PropertyKey, never>
        Returns: {
          city_id: string
          score: number
        }[]
      }
      complete_onboarding: { Args: { p_username: string }; Returns: undefined }
      create_chat_room: {
        Args: {
          p_description: string
          p_is_lounge: boolean
          p_name: string
          p_tags: string[]
        }
        Returns: string
      }
      create_group_room: {
        Args: { p_member_ids: string[]; p_name: string }
        Returns: string
      }
      delete_my_account: { Args: { p_username: string }; Returns: undefined }
      delete_own_message: { Args: { p_id: string }; Returns: undefined }
      delete_room: { Args: { p_room_id: string }; Returns: undefined }
      export_my_data: { Args: Record<PropertyKey, never>; Returns: Json }
      get_feed: {
        Args: {
          p_after_id?: string
          p_after_score?: number
          p_as_of?: string
          p_category?: string
          p_city?: string
          p_limit?: number
          p_query?: string
        }
        Returns: {
          as_of: string
          author_avatar_url: string
          author_country_code: string
          author_country_uncertain: boolean
          author_id: string
          author_username: string
          category: string
          city_id: string
          comments_count: number
          content: string
          created_at: string
          edited_at: string
          id: string
          image_urls: string[]
          likes_count: number
          score: number
          similar_post: boolean
        }[]
      }
      get_leaderboard: {
        Args: Record<PropertyKey, never>
        Returns: {
          avatar_url: string | null
          country_code: string | null
          id: string
          username: string | null
          xp: number | null
        }[]
      }
      get_my_profile: {
        Args: Record<PropertyKey, never>
        Returns: {
          age_confirmed_at: string | null
          avatar_url: string | null
          badges: Json | null
          bio: string | null
          country_changes: number
          country_code: string | null
          country_since: string | null
          country_uncertain: boolean
          created_at: string
          id: string
          is_private_log: boolean | null
          is_stealth_mode: boolean | null
          is_test: boolean
          locale: string | null
          onboarded_at: string | null
          signup_country: string | null
          terms_accepted_at: string | null
          terms_version: string | null
          updated_at: string | null
          username: string
          username_updated_at: string | null
          xp: number | null
        }[]
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      hide_chat: { Args: { p_partner: string }; Returns: undefined }
      is_room_member: { Args: { rid: string }; Returns: boolean }
      is_room_owner: { Args: { rid: string }; Returns: boolean }
      is_room_owner_with_others: { Args: { rid: string }; Returns: boolean }
      mark_chat_read: {
        Args: { p_id: string; p_kind: string }
        Returns: undefined
      }
      my_chat_previews: {
        Args: Record<PropertyKey, never>
        Returns: {
          avatar_url: string
          content: string
          deleted: boolean
          id: string
          kind: string
          last_at: string
          msg_id: string
          sender_id: string
          username: string
        }[]
      }
      my_lounge_nickname: { Args: { p_room_id: string }; Returns: string }
      my_room_custom_names: {
        Args: Record<PropertyKey, never>
        Returns: {
          custom_name: string
          room_id: string
        }[]
      }
      my_room_owners: {
        Args: Record<PropertyKey, never>
        Returns: {
          owner_id: string
          room_id: string
        }[]
      }
      my_suspension: {
        Args: Record<PropertyKey, never>
        Returns: {
          ends_at: string
          reason: string
        }[]
      }
      my_unread_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          id: string
          kind: string
          n: number
        }[]
      }
      post_media_urls_ok: {
        Args: { author: string; urls: string[] }
        Returns: boolean
      }
      refresh_my_country: { Args: { p_time_zone?: string }; Returns: string }
      room_member_count: { Args: { rid: string }; Returns: number }
      search_open_rooms: {
        Args: { p_limit?: number; p_term?: string }
        Returns: {
          description: string
          id: string
          is_anonymous: boolean
          is_open: boolean
          name: string
          tags: string[]
        }[]
      }
      transfer_room_owner: {
        Args: { p_new_owner?: string; p_room_id: string }
        Returns: undefined
      }
      register_city: {
        Args: {
          p_country_code: string
          p_currency_code: string
          p_lat: number
          p_lng: number
          p_name: string
          p_timezone: string
        }
        Returns: undefined
      }
      suggest_city: {
        Args: {
          p_country_code: string
          p_currency_code: string
          p_lat: number
          p_lng: number
          p_name: string
          p_names?: Json
          p_timezone: string
        }
        Returns: undefined
      }
      visited_discovered_cities: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
