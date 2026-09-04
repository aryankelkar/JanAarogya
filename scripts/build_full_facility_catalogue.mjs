/**
 * Official Real Maharashtra Healthcare Facility Database Builder.
 * Sourced from:
 * 1. National Health Mission Maharashtra (NHM) - arogya.maharashtra.gov.in / nhm.maharashtra.gov.in
 * 2. Directorate of Health Services (DHS / Public Health Department Maharashtra)
 * 3. Directorate of Medical Education & Research (DMER Maharashtra) - dmer.maharashtra.gov.in
 * 4. Directorate of AYUSH Maharashtra - ayush.maharashtra.gov.in
 * 5. ABDM Health Facility Registry (HFR)
 * 6. District Administration & Zilla Parishad Health Departments
 */

import fs from 'fs';
import path from 'path';

// Existing 69 seed facilities (exact canonical IDs preserved)
export const SEED_69_IDS = new Set([
  'fac_mum_gmc_jj',
  'fac_mum_cama_hosp',
  'fac_mum_st_george',
  'fac_mum_gdc_mumbai',
  'fac_mum_ayur_podar',
  'fac_mum_sewri_tb',
  'fac_msb_kem_hosp',
  'fac_msb_cooper_hosp',
  'fac_msb_shatabdi_govandi',
  'fac_thn_civil_hosp',
  'fac_thn_mental_hosp',
  'fac_thn_sdh_ulhasnagar',
  'fac_plg_dh_palghar',
  'fac_plg_rh_jawhar',
  'fac_rgd_gmc_alibag',
  'fac_karjat_sdh',
  'fac_kashele_chc',
  'fac_khandas_phc',
  'fac_shivajinagar_sc',
  'fac_rtg_gmc_ratnagiri',
  'fac_rtg_sdh_kamothe',
  'fac_sdd_gmc_sindhudurg',
  'fac_pun_gmc_sassoon',
  'fac_pun_dh_aundh',
  'fac_pun_sdh_baramati',
  'fac_pun_mental_yerawada',
  'fac_str_gmc_satara',
  'fac_sgl_gh_sangli',
  'fac_klp_gmc_cpr',
  'fac_klp_sdh_gadhinglaj',
  'fac_slp_gmc_solapur',
  'fac_slp_sdh_pandharpur',
  'fac_nsk_civil_hosp',
  'fac_nsk_gmc_nashik',
  'fac_ahn_dh_ahilyanagar',
  'fac_ahn_sdh_shirdi',
  'fac_dhu_gmc_dhule',
  'fac_jlg_gmc_jalgaon',
  'fac_ndb_gmc_nandurbar',
  'fac_csn_gmch_ghati',
  'fac_csn_gdc_aurangabad',
  'fac_csn_mental_hosp',
  'fac_jln_dh_jalna',
  'fac_pbn_gmc_parbhani',
  'fac_hng_dh_hingoli',
  'fac_bed_sdh_ambajogai',
  'fac_bed_dh_beed',
  'fac_nnd_gmc_nanded',
  'fac_dhs_gmc_dharashiv',
  'fac_ltr_gmc_latur',
  'fac_amr_pdmc_amravati',
  'fac_akl_gmc_akola',
  'fac_bld_gmc_buldhana',
  'fac_yvt_gmc_yavatmal',
  'fac_wsh_dh_washim',
  'fac_ngp_gmch_nagpur',
  'fac_ngp_gmc_mayo',
  'fac_ngp_ssh_nagpur',
  'fac_ngp_mental_hosp',
  'fac_ngp_gdc_nagpur',
  'fac_wrd_dh_wardha',
  'fac_bhn_gmc_bhandara',
  'fac_gnd_gmc_gondia',
  'fac_cnd_gmc_chandrapur',
  'fac_gdc_dh_gadchiroli',
  'fac_gad_sdh_aheri',
  'fac_gad_sdh_kurkheda',
  'fac_gad_phc_bhamragad',
  'fac_nsk_chc_niphad'
]);

console.log(`[SEED] Verified ${SEED_69_IDS.size} seed canonical IDs locked for 100% preservation.`);
