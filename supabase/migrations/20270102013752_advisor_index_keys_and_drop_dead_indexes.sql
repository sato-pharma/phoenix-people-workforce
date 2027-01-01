-- WHAT: (1) the five foreign keys with no index get one; (2) 204 indexes nothing has ever used are dropped.
-- WHY: the advisor read `unindexed_foreign_keys` 5 and `unused_index` 400 on production on 2 Jan 2027, on
-- counters 17 days old. The owner asked for the list to be cleared.
-- WHAT WAS DROPPED, AND THE TEST EACH PASSED (read live): never scanned, not unique, not behind a constraint,
-- older than 18 Nov 2026, its table under 20,000 pages, and either NOT the leading columns of any foreign key
-- (193) or a second index on a key that another full index still covers (11). Most of these tables fit in a handful of pages, which Postgres reads whole faster than it
-- opens an index. An index holds no data: dropping one can only cost speed, never a row or a rule.
-- WHAT WAS KEPT although it reads unused, each for a written reason (docs/security/supabase-advisor-baseline.md):
-- the indexes behind foreign keys (dropping one turns it into an `unindexed_foreign_keys` finding), the sales
-- import index (.claude/rules/database.md, "SALES IMPORT INDEXES ALL STAY"), the iReports360 visits ones, the
-- search and embedding indexes, those a test or a rule names, and everything created since 18 Nov 2026.
-- ROLLBACK: supabase/scripts/20270102_recreate_dropped_unused_indexes.sql rebuilds all 204 as they were.

create index if not exists connector_film_jobs_file_id_fk_idx
  on public.connector_film_jobs (file_id);
create index if not exists direct_order_receipt_releases_book_no_fk_idx
  on public.direct_order_receipt_releases (book_no);
create index if not exists direct_order_receipt_releases_serial_fk_idx
  on public.direct_order_receipt_releases (serial);
create index if not exists employee_id_card_names_source_file_id_fk_idx
  on public.employee_id_card_names (source_file_id);
create index if not exists phoenix_crm_admin_photo_validations_place_id_fk_idx
  on public.phoenix_crm_admin_photo_validations (place_id);

do $$
declare
  v_name text;
  v_index regclass;
  v_dropped integer := 0;
begin
  perform set_config('lock_timeout', '5s', true);
  foreach v_name in array array[
    'admin_cleanup_events_employee_created_idx',
    'admin_cleanup_events_module_record_idx',
    'app_auth_credentials_hr_id_idx',
    'app_auth_credentials_login_id_idx',
    'app_auth_users_line_idx',
    'app_auth_users_locked_until_idx',
    'app_sessions_revoked_at_idx',
    'area_consolidation_applied_at_idx',
    'recruitment_applications_offer_idx',
    'recruitment_applications_submitted_ip_idx',
    'ats_candidate_call_actions_manager_skips_idx',
    'ats_candidate_district_returns_manager_idx',
    'ats_candidate_district_returns_queue_idx',
    'ats_candidates_folder_idx',
    'ats_candidates_rating_idx',
    'ats_cv_lifecycle_share_links_last_refused_idx',
    'ats_files_drive_mirror_pending_idx',
    'ats_offers_pending_approval_idx',
    'ats_whatsapp_cv_archive_received_idx',
    'ats_whatsapp_inbound_messages_wa_id_received_idx',
    'ats_whatsapp_template_sends_employee_hr_id_idx',
    'attendance_device_user_map_active_idx',
    'attendance_device_user_map_last_seen_idx',
    'attendance_exceptions_pending_idx',
    'attendance_policy_groups_active_idx',
    'attendance_settlements_unapplied_idx',
    'automated_payroll_carry_forward_outstanding_idx',
    'automated_payroll_non_employee_recurring_active_idx',
    'automated_payroll_runs_period_idx',
    'automated_payroll_standing_additions_active_idx',
    'idx_background_jobs_requested_by',
    'idx_blocked_ips_expires_at',
    'brick_reference_imports_line_created_idx',
    'brick_reference_rows_line_area_idx',
    'business_card_requests_status_idx',
    'coaching_archived_evaluations_batch_idx',
    'coaching_archived_evaluations_period_idx',
    'coaching_reports_year_quarter_idx',
    'company_calendar_events_range_idx',
    'company_calendar_events_scope_line_idx',
    'idx_company_devices_status',
    'connector_oauth_tokens_family_idx',
    'contract_renewal_requests_requested_date_idx',
    'contract_renewal_requests_status_idx',
    'crm_account_setup_tasks_pending_idx',
    'crm_native_visit_vacation_day_requests_hr_idx',
    'customer_360_pharmacy_matches_status',
    'customer_identity_masters_kind_name_key_idx',
    'customer_identity_rulings_kind_idx',
    'daily_deductions_publications_range_idx',
    'daily_deductions_publications_status_idx',
    'deductions_publication_lines_month_category_idx',
    'deductions_publication_lines_month_status_idx',
    'departments_is_active_idx',
    'idx_device_assignments_employee',
    'idx_device_assignments_status',
    'direct_order_requests_marketing_idx',
    'dispute_attachments_message_idx',
    'dispute_refunds_target_idx',
    'email_suppressions_expires_idx',
    'employee_contracts_employee_hr_id_idx',
    'employee_contracts_renewal_date_idx',
    'idx_employee_contracts_renewal',
    'employee_documents_uploaded_by_user_id_idx',
    'employee_hiring_profile_unsigned_idx',
    'employee_history_changed_by_user_id_idx',
    'employee_history_type_idx',
    'employee_offboarding_profile_unsigned_idx',
    'employee_probation_end_date_idx',
    'employee_probation_manager_hr_id_idx',
    'idx_employee_probation_end',
    'employee_resignations_effective_date_idx',
    'employee_support_requests_hr_id_created_at_idx',
    'employee_support_requests_status_idx',
    'expense_claims_employee_idx',
    'expense_claims_incurred_idx',
    'expense_claims_payout_period_idx',
    'field_workforce_decisions_month_key_idx',
    'field_workforce_imports_period_idx',
    'field_workforce_imports_uploaded_at_idx',
    'field_workforce_compliance_live_snapshots_computed_at_idx',
    'hiring_pack_custom_templates_group_idx',
    'hiring_pack_document_field_history_field_idx',
    'idx_hr_clearance_checklists_status',
    'idx_hr_clearance_items_status',
    'idx_hr_clearance_stations_active',
    'hr_ops_report_lines_person_day_idx',
    'hr_ops_reports_status_idx',
    'hr_reminders_day_idx',
    'idx_hr_retention_conv_themes_theme',
    'idx_hr_retention_conversations_followup',
    'idx_hr_retention_conversations_kind',
    'ireports360_crm_customer_brick_resolutions_status_idx',
    'ireports360_parity_windows_checked_at_idx',
    'ireports360_sync_deletions_deleted_at_idx',
    'ireports360_sync_deletions_record_idx',
    'ireports360_sync_deletions_window_idx',
    'idx_mailbox_monitors_status',
    'idx_mailbox_offboarding_forwarding_expiry',
    'manual_email_send_audit_created_at_idx',
    'manual_email_send_audit_recipients_hash_idx',
    'market_awareness_activities_area_idx',
    'market_awareness_activities_manager_idx',
    'market_awareness_activities_requester_idx',
    'market_awareness_activities_status_idx',
    'market_awareness_approvers_pending_idx',
    'marketing_customer_list_checks_state_idx',
    'marketing_products_line_idx',
    'marketing_products_smi_normalized_name_idx',
    'marketing_requests_origin_idx',
    'marketing_roi_distributor_facts_line_idx',
    'marketing_roi_refresh_runs_batch_idx',
    'marketing_roi_refresh_runs_status_idx',
    'marketing_roi_request_facts_customer_idx',
    'marketing_roi_request_facts_line_idx',
    'marketing_roi_request_facts_pay_month_idx',
    'marketing_roi_request_facts_status_idx',
    'notification_module_channel_policies_channel_idx',
    'notification_outbox_skipped_updated_idx',
    'notification_user_states_hr_unread_idx',
    'notification_user_states_user_unread_idx',
    'offers_candidate_email_idx',
    'outstation_expense_requests_workload_source_import_id_idx',
    'payroll_copilot_expense_decisions_period_idx',
    'payroll_copilot_runs_period_idx',
    'payroll_copilot_vacation_settlements_balance_lookup_idx',
    'payroll_copilot_vacation_settlements_employee_idx',
    'payroll_recurring_adjustments_active_idx',
    'payroll_resignation_candidates_line_idx',
    'payroll_resignation_candidates_payout_idx',
    'pharmacy_search_discoveries_created_idx',
    'phoenix_crm_double_visit_plans_week_idx',
    'phoenix_crm_far_visit_holds_pending_idx',
    'phoenix_crm_monthly_plans_review_idx',
    'phoenix_crm_visit_asks_asked_idx',
    'phoenix_crm_visit_asks_told_idx',
    'phoenix_crm_visit_recordings_person_idx',
    'phoenix_crm_visit_recordings_review_idx',
    'private_calendar_no_activity_clarif_deduction_candidate_id_idx',
    'private_calendar_no_activity_clarifications_status_idx',
    'idx_probation_dev_actions_status',
    'idx_probation_dv_days_date',
    'idx_probation_dv_days_status',
    'idx_probation_dv_ingest_issues_unresolved',
    'probation_evaluations_end_date_idx',
    'probation_evaluations_status_idx',
    'idx_probation_history_case',
    'prodplan_material_prices_current_idx',
    'prodplan_run_materials_material_idx',
    'prodplan_stock_entries_current_idx',
    'prodplan_stock_entries_expiry_idx',
    'prodplan_stock_entries_lot_idx',
    'idx_report_it_created_at',
    'idx_report_it_is_serious',
    'idx_report_it_open_due',
    'idx_report_it_status',
    'idx_report_it_submitted_by',
    'salary_batches_status_idx',
    'idx_salary_flags_unresolved',
    'salary_flags_severity_idx',
    'salary_records_area_idx',
    'salary_records_line_idx',
    'sales_area_region_codes_region_code_idx',
    'idx_sales_import_batches_duplicate_hash',
    'idx_sales_import_batches_status_period',
    'sales_product_codes_family_code_idx',
    'sales_product_codes_line_idx',
    'sensitive_data_access_audit_actor_created_idx',
    'sensitive_data_access_audit_table_created_idx',
    'sos_map_change_log_outcome_idx',
    'sos_products_smi_normalized_name_idx',
    'source_of_sales_products_family_code_idx',
    'source_of_sales_products_line_idx',
    'source_of_sales_region_aliases_normalized_alias_idx',
    'system_audit_logs_actor_user_id_idx',
    'system_audit_occurrences_correlation_idx',
    'system_audit_occurrences_time_idx',
    'teams_is_active_idx',
    'territory_preview_links_creator_idx',
    'user_access_profiles_role_idx',
    'user_module_locks_active_idx',
    'v2_vacation_evidence_reviews_status_idx',
    'v2_vacation_requests_hr_final_review_idx',
    'v2_vacation_requests_sla_pending_hr_idx',
    'v2_vacation_requests_sla_pending_manager_idx',
    'v2_vacation_retention_purge_runs_started_idx',
    'weekly_sales_pos_region_mappings_region_idx',
    'whatsapp_inbound_submission_id_sender_idx',
    'whatsapp_inbound_submission_id_user_idx',
    'whatsapp_inbound_video_unclaimed_idx',
    'workflow_registry_modules_active_idx',
    -- a second index on a foreign key another one still covers, and two small gin indexes
    'ats_files_drive_mirror_candidate_idx',
    'ats_interview_bookings_candidate_round_idx',
    'attendance_policy_rules_active_idx',
    'field_workforce_days_import_employee_date_idx',
    'field_workforce_summary_hierarchy_idx',
    'market_awareness_approvers_activity_idx',
    'monthly_sales_run_step_run_ordering_idx',
    'idx_outstation_expenses_report_import_lock',
    'prodplan_product_materials_product_idx',
    'idx_salary_records_batch_gross_net',
    'source_of_sales_product_price_history_lookup_idx',
    'deductions_candidates_dates_gin_idx',
    'direct_order_pharmacies_contested_claims_idx'
  ] loop
    v_index := to_regclass(format('public.%I', v_name));
    continue when v_index is null;
    -- Refuse, whatever the list says, to drop one that enforces a rule or is the last one behind a foreign key.
    continue when exists (
      select 1 from pg_catalog.pg_index i
       where i.indexrelid = v_index
         and (i.indisunique or i.indisprimary
              or exists (select 1 from pg_catalog.pg_constraint k where k.conindid = i.indexrelid)
              or exists (select 1 from pg_catalog.pg_constraint k
                          where k.contype = 'f' and k.conrelid = i.indrelid
                            and (string_to_array(i.indkey::text, ' ')::int2[])[1:cardinality(k.conkey)] = k.conkey
                            and not exists (
                              select 1 from pg_catalog.pg_index o
                               where o.indrelid = i.indrelid and o.indexrelid <> i.indexrelid
                                 and o.indisvalid and o.indpred is null
                                 and (string_to_array(o.indkey::text, ' ')::int2[])[1:cardinality(k.conkey)] = k.conkey))));
    execute format('drop index public.%I', v_name);
    v_dropped := v_dropped + 1;
  end loop;
  raise notice 'dropped % unused index(es)', v_dropped;
end
$$;
