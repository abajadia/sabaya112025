import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MacWindow } from '@/shared/components/window/MacWindow'
import { NumberInput } from '@/shared/components/NumberInput'
import { Select } from '@/shared/components/Select'
import { formatFr } from '@/shared/utils/number'

type Props = {
  open: boolean
  openSignal?: number
  onClose: () => void
}

type PlanningHorizon = 'month' | 'quarter' | 'year'

type ExpenseFamily = {
  id: string
  label: string
  description: string
  icon: string
  colorClass: string
  isCustom?: boolean
}

type PurchasesFilters = {
  families: ExpenseFamily['id'][]
  cadence: Array<ExpenseCategory['cadence']>
  impacts: Array<ExpenseCategory['impact']>
}

const DEFAULT_FILTERS: PurchasesFilters = {
  families: [],
  cadence: [],
  impacts: [],
}

type FilterPopoverMetrics =
  | {
      popoverLeft: number
      popoverTop: number
      anchorRect: { left: number; top: number; width: number; height: number }
      viewport: { width: number; height: number }
      buttonStyles: {
        fontSize?: string
        lineHeight?: string
        gap?: string
        paddingTop?: string
        paddingBottom?: string
        paddingLeft?: string
        paddingRight?: string
        borderRadius?: string
        iconWidth?: string
        iconHeight?: string
      } | null
      badgeStyles: {
        fontSize?: string
        lineHeight?: string
        paddingInline?: string
        paddingLeft?: string
        paddingRight?: string
        minWidth?: string
        height?: string
        borderRadius?: string
      } | null
      buttonBox: { width: number; height: number }
      buttonScale: { x: number; y: number }
    }
  | null

const BASE_EXPENSE_FAMILIES: ExpenseFamily[] = [
  {
    id: 'production',
    label: 'Production & matières',
    description: 'Ingrédients, formulation et industrialisation des produits.',
    icon: 'science',
    colorClass: 'bg-emerald-500',
  },
  {
    id: 'packaging',
    label: 'Packaging & identité',
    description: 'Tout ce qui entoure le conditionnement et la présentation.',
    icon: 'inventory_2',
    colorClass: 'bg-amber-500',
  },
  {
    id: 'logistics',
    label: 'Transport & logistique',
    description: 'Acheminement, stockage et livraisons.',
    icon: 'local_shipping',
    colorClass: 'bg-sky-500',
  },
  {
    id: 'marketing',
    label: 'Marketing & influence',
    description: 'Acquisition client, visibilité et contenus.',
    icon: 'campaign',
    colorClass: 'bg-pink-500',
  },
  {
    id: 'distribution',
    label: 'Distribution & ventes',
    description: 'Frais liés aux canaux de vente et à l’expérience client.',
    icon: 'storefront',
    colorClass: 'bg-indigo-500',
  },
  {
    id: 'people',
    label: 'RH & formation',
    description: 'Salaires, coaching, santé et sécurité au travail.',
    icon: 'group',
    colorClass: 'bg-rose-500',
  },
  {
    id: 'finance',
    label: 'Finance & services',
    description: 'Assurances, coûts bancaires et expertise externe.',
    icon: 'account_balance',
    colorClass: 'bg-purple-500',
  },
  {
    id: 'compliance',
    label: 'Conformité & qualité',
    description: 'Normes cosmétiques, certifications et tests.',
    icon: 'verified_user',
    colorClass: 'bg-teal-500',
  },
  {
    id: 'sustainability',
    label: 'Impact & RSE',
    description: 'Engagements durables, recyclage et compensation.',
    icon: 'eco',
    colorClass: 'bg-lime-500',
  },
  {
    id: 'support',
    label: 'Support & opérations',
    description: 'Vie quotidienne de l’entreprise et services généraux.',
    icon: 'handyman',
    colorClass: 'bg-slate-500',
  },
]

const CADENCE_ORDER: ExpenseCategory['cadence'][] = ['Ponctuel', 'Mensuel', 'Trimestriel', 'Annuel']
const IMPACT_ORDER: ExpenseCategory['impact'][] = ['Fixe', 'Variable', 'Investissement']

const CADENCE_HINTS: Record<ExpenseCategory['cadence'], string> = {
  Ponctuel: 'Dépenses uniques ou projets ciblés.',
  Mensuel: 'Charges récurrentes à suivre de près.',
  Trimestriel: 'Campagnes saisonnières et animations.',
  Annuel: 'Renouvellements, audits et certifications.',
}

const IMPACT_HINTS: Record<ExpenseCategory['impact'], string> = {
  Fixe: 'Coûts indispensables indépendants du volume.',
  Variable: 'Évolue avec la production ou les ventes.',
  Investissement: 'Efforts structurants à moyen terme.',
}

const CUSTOM_FAMILY_ID = '__custom__'

function slugifyId(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

type ExpenseCategory = {
  id: string
  familyId: string
  name: string
  description: string
  cadence: 'Ponctuel' | 'Mensuel' | 'Trimestriel' | 'Annuel'
  impact: 'Fixe' | 'Variable' | 'Investissement'
  tags: string[]
  examples: string[]
  defaultBudget: number
  defaultActual: number
  kpi: string
  isCustom?: boolean
}

type ExpenseDraft = {
  name: string
  familyId: string
  customFamilyLabel: string
  cadence: ExpenseCategory['cadence']
  impact: ExpenseCategory['impact']
  description: string
  budget: number
  actual: number
}

const BASE_EXPENSE_CATEGORIES: ExpenseCategory[] = [
  {
    id: 'raw-materials',
    familyId: 'production',
    name: 'Matières premières actives',
    description: 'Huiles, beurres, pigments, actifs et conservateurs certifiés.',
    cadence: 'Mensuel',
    impact: 'Variable',
    tags: ['Laboratoire', 'Formulation'],
    examples: ['Huiles végétales bio', 'Actifs anti-âge', 'Conservateurs naturels'],
    defaultBudget: 3200,
    defaultActual: 2940,
    kpi: 'Coût matière / CA',
  },
  {
    id: 'bases-neutres',
    familyId: 'production',
    name: 'Bases neutres & excipients',
    description: 'Bases de crèmes, émulsifiants, gels et tensioactifs.',
    cadence: 'Mensuel',
    impact: 'Variable',
    tags: ['Production', 'Bulk'],
    examples: ['Bases lavantes', 'Épaississants', 'Agents de texture'],
    defaultBudget: 1100,
    defaultActual: 860,
    kpi: 'Part des bases dans le coût matière',
  },
  {
    id: 'contract-manufacturing',
    familyId: 'production',
    name: 'Sous-traitance & façonnage',
    description: 'Production externalisée, remplissage, conditionnement.',
    cadence: 'Ponctuel',
    impact: 'Investissement',
    tags: ['Façonnier', 'Industrialisation'],
    examples: ['Lots pilote', 'Conditionnement semi-automatisé', 'Assemblage kit promotionnel'],
    defaultBudget: 2800,
    defaultActual: 3100,
    kpi: 'Taux d’externalisation',
  },
  {
    id: 'quality-tests',
    familyId: 'compliance',
    name: 'Contrôle qualité & tests',
    description: 'Tests microbiologiques, stabilité, challenge-test, dossiers DIP.',
    cadence: 'Trimestriel',
    impact: 'Fixe',
    tags: ['Règlementaire', 'Sécurité'],
    examples: ['Challenge test', 'Notification CPNP', 'Rapport toxicologique'],
    defaultBudget: 1800,
    defaultActual: 1650,
    kpi: 'Conformité tests à jour',
  },
  {
    id: 'certifications',
    familyId: 'compliance',
    name: 'Certifications & labels',
    description: 'Label bio, halal, cruelty-free, audits et renouvellements.',
    cadence: 'Annuel',
    impact: 'Investissement',
    tags: ['Label', 'Audit'],
    examples: ['Renouvellement label bio', 'Audit GMP', 'Certification cruelty-free'],
    defaultBudget: 2100,
    defaultActual: 700,
    kpi: 'Labels actifs',
  },
  {
    id: 'primary-packaging',
    familyId: 'packaging',
    name: 'Packaging primaire',
    description: 'Flacons, pots airless, pipettes et accessoires spécifiques.',
    cadence: 'Mensuel',
    impact: 'Variable',
    tags: ['Conditionnement', 'Image'],
    examples: ['Flacons verre teinté', 'Pots airless', 'Pipettes sérum'],
    defaultBudget: 2500,
    defaultActual: 2340,
    kpi: 'Coût packaging / produit',
  },
  {
    id: 'secondary-packaging',
    familyId: 'packaging',
    name: 'Packaging secondaire & PLV',
    description: 'Étuis, coffrets, calages, displays et documents imprimés.',
    cadence: 'Mensuel',
    impact: 'Variable',
    tags: ['Branding', 'Retail'],
    examples: ['Étuis carton FSC', 'Fourreaux cadeaux', 'Présentoir boutique'],
    defaultBudget: 1450,
    defaultActual: 1280,
    kpi: 'Budget packaging marketing',
  },
  {
    id: 'labels',
    familyId: 'packaging',
    name: 'Étiquettes & notices',
    description: 'Création, impression, traductions et mises à jour INCI.',
    cadence: 'Trimestriel',
    impact: 'Fixe',
    tags: ['Règlementaire', 'Multi-langues'],
    examples: ['Relecture INCI', 'Impression multi-langues', 'Pictogrammes obligation'],
    defaultBudget: 600,
    defaultActual: 420,
    kpi: 'Conformité étiquetage',
  },
  {
    id: 'lab-consumables',
    familyId: 'support',
    name: 'Consommables laboratoire',
    description: 'Gants, verrerie, spatules, nettoyants et équipements de test.',
    cadence: 'Mensuel',
    impact: 'Fixe',
    tags: ['Hygiène', 'Laboratoire'],
    examples: ['Gants nitrile', 'Pipettes stériles', 'Lessive désinfectante'],
    defaultBudget: 420,
    defaultActual: 410,
    kpi: 'Disponibilité kit labo',
  },
  {
    id: 'equipment-maintenance',
    familyId: 'support',
    name: 'Équipement & maintenance',
    description: 'Mixers, balances, maintenance préventive et calibrations.',
    cadence: 'Annuel',
    impact: 'Investissement',
    tags: ['Capex', 'Maintenance'],
    examples: ['Maintenance mélangeur', 'Calibration balances', 'Achat viscosimètre'],
    defaultBudget: 1900,
    defaultActual: 950,
    kpi: 'Plan de maintenance respecté',
  },
  {
    id: 'inbound-logistics',
    familyId: 'logistics',
    name: 'Transport amont',
    description: 'Frais d’import, douanes, transitaires et assurances cargo.',
    cadence: 'Mensuel',
    impact: 'Variable',
    tags: ['Supply', 'International'],
    examples: ['Transit matières', 'Frais douaniers', 'Assurance transport'],
    defaultBudget: 1350,
    defaultActual: 1580,
    kpi: 'Coût logistique / lot',
  },
  {
    id: 'outbound-logistics',
    familyId: 'logistics',
    name: 'Livraisons clients',
    description: 'Transport boutiques, e-commerce, retours et SAV.',
    cadence: 'Mensuel',
    impact: 'Variable',
    tags: ['E-commerce', 'Retail'],
    examples: ['Transport palette', 'Colis express', 'Frais retours clients'],
    defaultBudget: 1700,
    defaultActual: 1620,
    kpi: 'Frais transport / commande',
  },
  {
    id: 'warehousing',
    familyId: 'logistics',
    name: 'Stockage & entrepôts',
    description: 'Location d’espace, inventaires, WMS et manutention.',
    cadence: 'Mensuel',
    impact: 'Fixe',
    tags: ['Logistique', 'WMS'],
    examples: ['Location dépôt', 'Inventaire tournant', 'Prestation 3PL'],
    defaultBudget: 980,
    defaultActual: 1010,
    kpi: 'Rotation stock',
  },
  {
    id: 'marketing-digital',
    familyId: 'marketing',
    name: 'Marketing digital & Ads',
    description: 'Campagnes Meta/Google, retargeting et automation CRM.',
    cadence: 'Mensuel',
    impact: 'Variable',
    tags: ['Acquisition', 'CRM'],
    examples: ['Meta Ads', 'Google Shopping', 'SMS réactivation'],
    defaultBudget: 2100,
    defaultActual: 1980,
    kpi: 'ROAS marketing',
  },
  {
    id: 'influence-pr',
    familyId: 'marketing',
    name: 'Influence & relations presse',
    description: 'Collabs, gifting, attachée de presse et events médias.',
    cadence: 'Mensuel',
    impact: 'Variable',
    tags: ['Influence', 'PR'],
    examples: ['Press kits', 'Cachets influenceurs', 'Événement presse'],
    defaultBudget: 1600,
    defaultActual: 1840,
    kpi: 'Coût par activation',
  },
  {
    id: 'content-creation',
    familyId: 'marketing',
    name: 'Production de contenu',
    description: 'Shooting photo, vidéo, motion design et retouches.',
    cadence: 'Trimestriel',
    impact: 'Investissement',
    tags: ['Studio', 'Brand'],
    examples: ['Shooting collection', 'Montage vidéo tutoriel', 'Retouches packshot'],
    defaultBudget: 2400,
    defaultActual: 2160,
    kpi: 'Coût contenu / lancement',
  },
  {
    id: 'merchandising',
    familyId: 'distribution',
    name: 'Merchandising boutique',
    description: 'PLV, testers, mobilier, présentoirs et vitrines.',
    cadence: 'Trimestriel',
    impact: 'Investissement',
    tags: ['Retail', 'Expérience'],
    examples: ['Kit merchandising corner', 'Fabrication présentoir', 'Testers boutique'],
    defaultBudget: 1800,
    defaultActual: 1620,
    kpi: 'Score merchandising',
  },
  {
    id: 'marketplaces',
    familyId: 'distribution',
    name: 'Frais marketplaces & commissions',
    description: 'Commissions plateformes, frais d’intégration et catalogage.',
    cadence: 'Mensuel',
    impact: 'Variable',
    tags: ['E-commerce', 'Marketplace'],
    examples: ['Commission Amazon', 'Logistique FBA', 'Frais listing BeautySuccess'],
    defaultBudget: 2200,
    defaultActual: 2050,
    kpi: 'Part canal marketplace',
  },
  {
    id: 'boutiques-corners',
    familyId: 'distribution',
    name: 'Boutiques & pop-up stores',
    description: 'Loyers, charges, merchandising spécifique et animations.',
    cadence: 'Mensuel',
    impact: 'Fixe',
    tags: ['Retail', 'Pop-up'],
    examples: ['Location corner', 'Animation en magasin', 'Frais énergie boutique'],
    defaultBudget: 2600,
    defaultActual: 2480,
    kpi: 'Densité CA / m²',
  },
  {
    id: 'customer-care',
    familyId: 'distribution',
    name: 'Service client & retours',
    description: 'Supports, remboursements, emballage cadeaux et fidélité.',
    cadence: 'Mensuel',
    impact: 'Variable',
    tags: ['SAV', 'Fidélisation'],
    examples: ['Plateforme support', 'Cadeaux fidélité', 'Bon d’achat retour'],
    defaultBudget: 950,
    defaultActual: 890,
    kpi: 'Satisfaction client',
  },
  {
    id: 'salaries-production',
    familyId: 'people',
    name: 'Salaires équipe production',
    description: 'Laborantins, responsables qualité, coordinateurs supply.',
    cadence: 'Mensuel',
    impact: 'Fixe',
    tags: ['RH', 'Atelier'],
    examples: ['Salaire chef de production', 'Prime hygiène', 'Heures supplémentaires'],
    defaultBudget: 5400,
    defaultActual: 5280,
    kpi: 'Productivité labo',
  },
  {
    id: 'salaries-sales',
    familyId: 'people',
    name: 'Salaires & commissions vente',
    description: 'Beauty advisors, commerciaux B2B, primes objectif.',
    cadence: 'Mensuel',
    impact: 'Fixe',
    tags: ['RH', 'Vente'],
    examples: ['Salaire conseiller beauté', 'Commission wholesale', 'Prime objectifs'],
    defaultBudget: 4700,
    defaultActual: 4420,
    kpi: 'Coût force vente / CA',
  },
  {
    id: 'training',
    familyId: 'people',
    name: 'Formation & coaching',
    description: 'Protocoles de vente, dermocosmétique, e-learning, sécurité.',
    cadence: 'Trimestriel',
    impact: 'Investissement',
    tags: ['RH', 'Formation'],
    examples: ['Formation protocole spa', 'Atelier dermocosmétique', 'E-learning merchandising'],
    defaultBudget: 720,
    defaultActual: 680,
    kpi: 'Taux formation complétée',
  },
  {
    id: 'hr-benefits',
    familyId: 'people',
    name: 'Avantages & bien-être',
    description: 'Mutuelle, médecine du travail, événements internes.',
    cadence: 'Mensuel',
    impact: 'Fixe',
    tags: ['RH', 'Culture'],
    examples: ['Mutuelle santé', 'Team building', 'Forfait transport'],
    defaultBudget: 650,
    defaultActual: 630,
    kpi: 'Engagement équipes',
  },
  {
    id: 'legal-services',
    familyId: 'finance',
    name: 'Juridique & comptabilité',
    description: 'Honoraires expert-comptable, avocat, commissaire aux comptes.',
    cadence: 'Mensuel',
    impact: 'Fixe',
    tags: ['Finance', 'Conseil'],
    examples: ['Clôture comptable', 'Rédaction CGV', 'Audit légal'],
    defaultBudget: 1500,
    defaultActual: 1500,
    kpi: 'Clôture dans les délais',
  },
  {
    id: 'insurances',
    familyId: 'finance',
    name: 'Assurances & garanties',
    description: 'RC pro, multirisque, assurances transports et produits.',
    cadence: 'Annuel',
    impact: 'Fixe',
    tags: ['Risque', 'Prévention'],
    examples: ['RC professionnelle', 'Assurance entrepôt', 'Extension garantie produit'],
    defaultBudget: 980,
    defaultActual: 980,
    kpi: 'Couverture risques critique',
  },
  {
    id: 'banking-fees',
    familyId: 'finance',
    name: 'Frais bancaires & financement',
    description: 'Intérêts d’emprunts, commissions POS, frais de change.',
    cadence: 'Mensuel',
    impact: 'Variable',
    tags: ['Trésorerie', 'Financement'],
    examples: ['Commission CB', 'Frais change USD', 'Intérêts ligne crédit'],
    defaultBudget: 870,
    defaultActual: 940,
    kpi: 'Coût financier / CA',
  },
  {
    id: 'software-stack',
    familyId: 'support',
    name: 'Outils digitaux & SaaS',
    description: 'ERP, WMS, CRM, support client, back-office e-commerce.',
    cadence: 'Mensuel',
    impact: 'Fixe',
    tags: ['Digital', 'Data'],
    examples: ['Licence ERP', 'Plateforme e-commerce', 'Outil support client'],
    defaultBudget: 1250,
    defaultActual: 1310,
    kpi: 'Coût outils / commande',
  },
  {
    id: 'utilities',
    familyId: 'support',
    name: 'Charges fixes & énergie',
    description: 'Électricité labo, eau osmosée, internet fibre et téléphonie.',
    cadence: 'Mensuel',
    impact: 'Fixe',
    tags: ['Opérations', 'Énergie'],
    examples: ['Électricité atelier', 'Abonnement eau déminéralisée', 'Fibre dédiée'],
    defaultBudget: 890,
    defaultActual: 910,
    kpi: 'Coût énergie / lot',
  },
  {
    id: 'cleaning-security',
    familyId: 'support',
    name: 'Nettoyage & sécurité',
    description: 'Prestations de ménage, EPI, contrôles SST et extincteurs.',
    cadence: 'Mensuel',
    impact: 'Fixe',
    tags: ['Hygiène', 'Sécurité'],
    examples: ['Nettoyage atelier', 'Maintenance extincteurs', 'EPI laboratoire'],
    defaultBudget: 530,
    defaultActual: 505,
    kpi: 'Conformité audits HSE',
  },
  {
    id: 'sustainability',
    familyId: 'sustainability',
    name: 'Initiatives durables',
    description: 'Programmes de recyclage, sourcing responsable, RSE.',
    cadence: 'Trimestriel',
    impact: 'Investissement',
    tags: ['RSE', 'Impact'],
    examples: ['Collecte emballages', 'Audit carbone', 'Certification B Corp'],
    defaultBudget: 900,
    defaultActual: 620,
    kpi: 'Budget RSE engagé',
  },
  {
    id: 'carbon-offset',
    familyId: 'sustainability',
    name: 'Compensation & innovation verte',
    description: 'Compensation carbone, matériaux biosourcés, veille green.',
    cadence: 'Annuel',
    impact: 'Investissement',
    tags: ['Innovation', 'Écologie'],
    examples: ['Partenariat reforestation', 'Matériaux recyclés', 'Prototype refill'],
    defaultBudget: 650,
    defaultActual: 300,
    kpi: 'Projets verts lancés',
  },
  {
    id: 'events',
    familyId: 'marketing',
    name: 'Événements & pop-up',
    description: 'Organisation d’ateliers, masterclass, pop-up et salons.',
    cadence: 'Trimestriel',
    impact: 'Investissement',
    tags: ['Expérience', 'Communauté'],
    examples: ['Pop-up week-end', 'Atelier diagnostic peau', 'Stand salon professionnel'],
    defaultBudget: 2100,
    defaultActual: 2240,
    kpi: 'Coût événement / leads',
  },
  {
    id: 'r-and-d',
    familyId: 'production',
    name: 'Recherche & développement',
    description: 'Veille tendances, prototypes, tests consommateurs.',
    cadence: 'Trimestriel',
    impact: 'Investissement',
    tags: ['Innovation', 'Produit'],
    examples: ['Campagnes tests panel', 'Prototype texture', 'Veille actifs'],
    defaultBudget: 1600,
    defaultActual: 1540,
    kpi: 'Projets R&D actifs',
  },
  {
    id: 'photography-props',
    familyId: 'marketing',
    name: 'Accessoires shooting & décor',
    description: 'Fond photo, accessoires, stylisme produits.',
    cadence: 'Ponctuel',
    impact: 'Variable',
    tags: ['Créa', 'Brand'],
    examples: ['Décor shooting', 'Location studio', 'Accessoires tendances'],
    defaultBudget: 720,
    defaultActual: 650,
    kpi: 'Qualité contenu perçue',
  },
  {
    id: 'market-intelligence',
    familyId: 'marketing',
    name: 'Études & veille marché',
    description: 'Panels consommateurs, benchmark concurrence, data insights.',
    cadence: 'Trimestriel',
    impact: 'Investissement',
    tags: ['Insights', 'Stratégie'],
    examples: ['Etude panel soin', 'Benchmark prix', 'Veille tendances clean beauty'],
    defaultBudget: 980,
    defaultActual: 1040,
    kpi: 'Actualisation insights',
  },
  {
    id: 'it-support',
    familyId: 'support',
    name: 'Support IT & cybersécurité',
    description: 'Maintenance postes, sauvegardes, licences sécurité.',
    cadence: 'Mensuel',
    impact: 'Fixe',
    tags: ['IT', 'Sécurité'],
    examples: ['Infogérance', 'Antivirus entreprise', 'Backup serveur'],
    defaultBudget: 640,
    defaultActual: 700,
    kpi: 'Disponibilité système',
  },
  {
    id: 'csr-communication',
    familyId: 'sustainability',
    name: 'Communication RSE & reporting',
    description: 'Rapport impact, contenus transparence, certifications sociales.',
    cadence: 'Annuel',
    impact: 'Fixe',
    tags: ['RSE', 'Communication'],
    examples: ['Rapport RSE', 'Campagne transparence', 'Audit fournisseurs'],
    defaultBudget: 520,
    defaultActual: 450,
    kpi: 'Indicateurs ESG diffusés',
  },
  {
    id: 'crm-loyalty',
    familyId: 'distribution',
    name: 'CRM & fidélisation',
    description: 'Programmes VIP, cashback, segmentation et automation.',
    cadence: 'Mensuel',
    impact: 'Variable',
    tags: ['CRM', 'Loyalty'],
    examples: ['Programme VIP', 'Cashback marketplace', 'Automation anniversaire'],
    defaultBudget: 890,
    defaultActual: 920,
    kpi: 'Valeur client sur 12 mois',
  },
  {
    id: 'wholesale-support',
    familyId: 'distribution',
    name: 'Support wholesale & export',
    description: 'Traductions, fiches techniques, catalogues B2B, échantillons.',
    cadence: 'Trimestriel',
    impact: 'Variable',
    tags: ['B2B', 'Export'],
    examples: ['Traduction fiches', 'Kit échantillons', 'Catalogue distributeur'],
    defaultBudget: 760,
    defaultActual: 540,
    kpi: 'Nouveaux comptes ouverts',
  },
  {
    id: 'professional-services',
    familyId: 'finance',
    name: 'Conseil stratégique & coaching',
    description: 'Mentorat retail, accompagnement branding, stratégie pricing.',
    cadence: 'Ponctuel',
    impact: 'Investissement',
    tags: ['Conseil', 'Stratégie'],
    examples: ['Mentorat category manager', 'Mission pricing', 'Audit marque'],
    defaultBudget: 1400,
    defaultActual: 1180,
    kpi: 'Projets conseil finalisés',
  },
]

const INITIAL_BUDGET: Record<string, number> = Object.fromEntries(
  BASE_EXPENSE_CATEGORIES.map((category) => [category.id, category.defaultBudget])
)
const INITIAL_ACTUAL: Record<string, number> = Object.fromEntries(
  BASE_EXPENSE_CATEGORIES.map((category) => [category.id, category.defaultActual])
)

export function PurchasesWindow({ open, openSignal = 0, onClose }: Props) {
  const [minimized, setMinimized] = useState(false)
  const [customCategories, setCustomCategories] = useState<ExpenseCategory[]>([])
  const [customFamilies, setCustomFamilies] = useState<ExpenseFamily[]>([])
  const families = useMemo(
    () => [...BASE_EXPENSE_FAMILIES, ...customFamilies],
    [customFamilies]
  )
  const allCategories = useMemo(
    () => [...BASE_EXPENSE_CATEGORIES, ...customCategories],
    [customCategories]
  )
  const [planningHorizon, setPlanningHorizon] = useState<PlanningHorizon>('month')
  const [searchTerm, setSearchTerm] = useState('')
  const [filters, setFilters] = useState<PurchasesFilters>({ ...DEFAULT_FILTERS })
  const [filtersOpen, setFiltersOpen] = useState(false)
  const filtersRef = useRef<HTMLDivElement | null>(null)
  const filterPopoverRef = useRef<HTMLDivElement | null>(null)
  const [filterPopoverMetrics, setFilterPopoverMetrics] = useState<FilterPopoverMetrics>(null)
  const [budgetByCategory, setBudgetByCategory] = useState<Record<string, number>>(() => ({ ...INITIAL_BUDGET }))
  const [actualByCategory, setActualByCategory] = useState<Record<string, number>>(() => ({ ...INITIAL_ACTUAL }))
  const [addExpenseOpen, setAddExpenseOpen] = useState(false)
  const [addExpenseDraft, setAddExpenseDraft] = useState<ExpenseDraft | null>(null)
  const [addExpenseError, setAddExpenseError] = useState<string | null>(null)

  useEffect(() => {
    if (open) setMinimized(false)
  }, [open])

  useEffect(() => {
    if (open) setMinimized(false)
  }, [openSignal, open])

  const filteredCategories = useMemo(() => {
    const term = searchTerm.trim().toLowerCase()
    return allCategories.filter((category) => {
      if (filters.families.length && !filters.families.includes(category.familyId)) return false
      if (filters.cadence.length && !filters.cadence.includes(category.cadence)) return false
      if (filters.impacts.length && !filters.impacts.includes(category.impact)) return false
      if (!term) return true
      const haystack = [
        category.name,
        category.description,
        category.tags.join(' '),
        category.examples.join(' '),
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(term)
    })
  }, [allCategories, filters, searchTerm])

  const activeFiltersCount = useMemo(
    () => filters.families.length + filters.cadence.length + filters.impacts.length,
    [filters]
  )
  const hasActiveFilters = activeFiltersCount > 0

  const cadenceOptions = useMemo(() => {
    const set = new Set<ExpenseCategory['cadence']>()
    allCategories.forEach((category) => set.add(category.cadence))
    return Array.from(set).sort(
      (a, b) => CADENCE_ORDER.indexOf(a) - CADENCE_ORDER.indexOf(b)
    )
  }, [allCategories])

  const impactOptions = useMemo(() => {
    const set = new Set<ExpenseCategory['impact']>()
    allCategories.forEach((category) => set.add(category.impact))
    return Array.from(set).sort((a, b) => IMPACT_ORDER.indexOf(a) - IMPACT_ORDER.indexOf(b))
  }, [allCategories])

  const pillBaseClass =
    'rounded-full border px-3 py-1.5 text-[10.2px] font-medium transition-all duration-200 ease-out shadow-[0_2px_6px_rgba(15,23,42,0.08)] backdrop-blur-sm hover:-translate-y-0.5 active:translate-y-0'
  const listButtonBaseClass =
    'flex w-full items-center justify-between rounded-2xl border px-4 py-2.5 text-[11.05px] font-medium transition-all duration-200 ease-out shadow-[0_1px_4px_rgba(15,23,42,0.08)] bg-white/80 backdrop-blur-sm hover:-translate-y-0.5 active:translate-y-0'

  const filterButtonClassName = `inline-flex items-center gap-1 h-9 rounded-full border px-3 text-[10.2px] transition-all ${
    filtersOpen || hasActiveFilters
      ? 'border-emerald-300 bg-emerald-50/70 text-emerald-700 shadow-sm hover:bg-emerald-50'
      : 'border-slate-200 bg-white/70 text-slate-700 hover:bg-white'
  }`

  const updateFilterPopoverCoords = useCallback(() => {
    if (typeof window === 'undefined') return
    const anchorEl = filtersRef.current
    if (!anchorEl) return
    const anchor = anchorEl.getBoundingClientRect()
    const button = anchorEl.querySelector('button') as HTMLButtonElement | null
    let buttonStyles: {
      fontSize?: string
      lineHeight?: string
      gap?: string
      paddingTop?: string
      paddingBottom?: string
      paddingLeft?: string
      paddingRight?: string
      borderRadius?: string
      iconWidth?: string
      iconHeight?: string
    } | null = null
    let badgeStyles: {
      fontSize?: string
      lineHeight?: string
      paddingInline?: string
      paddingLeft?: string
      paddingRight?: string
      minWidth?: string
      height?: string
      borderRadius?: string
    } | null = null
    let buttonBox: { width: number; height: number } | null = null
    let buttonScale: { x: number; y: number } | null = null

    if (button) {
      const computed = window.getComputedStyle(button)
      const icon = button.querySelector('svg') as SVGElement | null
      const iconComputed = icon ? window.getComputedStyle(icon) : null
      buttonStyles = {
        fontSize: computed.fontSize,
        lineHeight: computed.lineHeight,
        gap: computed.gap,
        paddingTop: computed.paddingTop,
        paddingBottom: computed.paddingBottom,
        paddingLeft: computed.paddingLeft,
        paddingRight: computed.paddingRight,
        borderRadius: computed.borderRadius,
        iconWidth: iconComputed?.width,
        iconHeight: iconComputed?.height,
      }
      const badge = button.querySelector('[data-filter-count]') as HTMLElement | null
      if (badge) {
        const badgeComputed = window.getComputedStyle(badge)
        badgeStyles = {
          fontSize: badgeComputed.fontSize,
          lineHeight: badgeComputed.lineHeight,
          paddingInline: badgeComputed.paddingInline,
          paddingLeft: badgeComputed.paddingLeft,
          paddingRight: badgeComputed.paddingRight,
          minWidth: badgeComputed.minWidth,
          height: badgeComputed.height,
          borderRadius: badgeComputed.borderRadius,
        }
      }
      const naturalWidth = button.offsetWidth || anchor.width
      const naturalHeight = button.offsetHeight || anchor.height
      const safeWidth = naturalWidth || anchor.width || 1
      const safeHeight = naturalHeight || anchor.height || 1
      const scaleX = safeWidth ? anchor.width / safeWidth : 1
      const scaleY = safeHeight ? anchor.height / safeHeight : 1
      buttonBox = { width: safeWidth, height: safeHeight }
      buttonScale = {
        x: Number.isFinite(scaleX) && scaleX > 0 ? scaleX : 1,
        y: Number.isFinite(scaleY) && scaleY > 0 ? scaleY : 1,
      }
    }

    if (!buttonBox) {
      buttonBox = { width: anchor.width || 1, height: anchor.height || 1 }
    }
    if (!buttonScale) {
      buttonScale = { x: 1, y: 1 }
    }

    setFilterPopoverMetrics({
      popoverLeft: anchor.left + anchor.width / 2,
      popoverTop: anchor.bottom + 12,
      anchorRect: {
        left: anchor.left,
        top: anchor.top,
        width: anchor.width,
        height: anchor.height,
      },
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
      },
      buttonStyles,
      badgeStyles,
      buttonBox,
      buttonScale,
    })
  }, [])

  const toggleFilter = useCallback(
    <K extends keyof PurchasesFilters>(key: K, value: PurchasesFilters[K][number]) => {
      setFilters((prev) => {
        const list = prev[key] as Array<PurchasesFilters[K][number]>
        const exists = list.includes(value)
        const next = exists ? list.filter((item) => item !== value) : [...list, value]
        return { ...prev, [key]: next } as PurchasesFilters
      })
    },
    []
  )

  const clearFilters = useCallback(() => {
    setFilters({ ...DEFAULT_FILTERS })
  }, [])

  useEffect(() => {
    if (!filtersOpen) return
    function onDocClick(ev: MouseEvent) {
      const target = ev.target as Node
      if (filtersRef.current?.contains(target)) return
      if (filterPopoverRef.current?.contains(target)) return
      setFiltersOpen(false)
    }
    function onKey(ev: KeyboardEvent) {
      if (ev.key === 'Escape') setFiltersOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [filtersOpen])

  useEffect(() => {
    if (!filtersOpen) {
      setFilterPopoverMetrics(null)
      return
    }
    updateFilterPopoverCoords()
    const handle = () => updateFilterPopoverCoords()
    window.addEventListener('resize', handle)
    window.addEventListener('scroll', handle, true)
    return () => {
      window.removeEventListener('resize', handle)
      window.removeEventListener('scroll', handle, true)
    }
  }, [filtersOpen, updateFilterPopoverCoords])

  const openAddExpenseDialog = useCallback(() => {
    const fallbackFamily = families[0]?.id ?? 'production'
    const defaultFamily = filters.families[0] ?? fallbackFamily
    setAddExpenseDraft({
      name: '',
      familyId: defaultFamily,
      customFamilyLabel: '',
      cadence: 'Mensuel',
      impact: 'Variable',
      description: '',
      budget: 0,
      actual: 0,
    })
    setAddExpenseError(null)
    setAddExpenseOpen(true)
  }, [families, filters.families])

  const closeAddExpenseDialog = useCallback(() => {
    setAddExpenseOpen(false)
    setAddExpenseDraft(null)
    setAddExpenseError(null)
  }, [])

  const handleAddExpenseDraftChange = useCallback((patch: Partial<ExpenseDraft>) => {
    setAddExpenseDraft((prev) => (prev ? { ...prev, ...patch } : prev))
    setAddExpenseError(null)
  }, [])

  const handleAddExpenseSubmit = useCallback(() => {
    if (!addExpenseDraft) return
    const name = addExpenseDraft.name.trim()
    if (!name) {
      setAddExpenseError('Le nom de la dépense est obligatoire.')
      return
    }
    let familyId = addExpenseDraft.familyId
    if (familyId === CUSTOM_FAMILY_ID) {
      const customLabel = addExpenseDraft.customFamilyLabel.trim()
      if (!customLabel) {
        setAddExpenseError('Précisez le nom de la famille personnalisée.')
        return
      }
      const existingFamily = families.find(
        (family) => family.label.toLowerCase() === customLabel.toLowerCase()
      )
      if (existingFamily) {
        familyId = existingFamily.id
      } else {
        const baseSlug = slugifyId(customLabel)
        let candidateId = baseSlug ? `custom-${baseSlug}` : `custom-${Date.now().toString(36)}`
        while (families.some((family) => family.id === candidateId)) {
          candidateId = `${candidateId}-${Math.random().toString(36).slice(2, 5)}`
        }
        const newFamily: ExpenseFamily = {
          id: candidateId,
          label: customLabel,
          description: 'Famille personnalisée.',
          icon: 'category',
          colorClass: 'bg-slate-500',
          isCustom: true,
        }
        setCustomFamilies((prev) => [...prev, newFamily])
        familyId = newFamily.id
      }
    }
    const id = `custom-${Date.now().toString(36)}`
    const newCategory: ExpenseCategory = {
      id,
      familyId,
      name,
      description: addExpenseDraft.description.trim() || 'Dépense personnalisée.',
      cadence: addExpenseDraft.cadence,
      impact: addExpenseDraft.impact,
      tags: [],
      examples: [],
      defaultBudget: addExpenseDraft.budget,
      defaultActual: addExpenseDraft.actual,
      kpi: 'KPI à définir',
      isCustom: true,
    }

    setCustomCategories((prev) => [...prev, newCategory])
    setBudgetByCategory((prev) => ({ ...prev, [id]: addExpenseDraft.budget }))
    setActualByCategory((prev) => ({ ...prev, [id]: addExpenseDraft.actual }))
    closeAddExpenseDialog()
  }, [addExpenseDraft, closeAddExpenseDialog, families])

  const horizonMultiplier = useMemo(() => {
    if (planningHorizon === 'quarter') return 3
    if (planningHorizon === 'year') return 12
    return 1
  }, [planningHorizon])

  const totalBudget = useMemo(() => {
    return Object.values(budgetByCategory).reduce((sum, value) => sum + value, 0)
  }, [budgetByCategory])

  const totalActual = useMemo(() => {
    return Object.values(actualByCategory).reduce((sum, value) => sum + value, 0)
  }, [actualByCategory])

  if (!open || minimized) return null

  return (
    <MacWindow
      title="Achats"
      dockId="purchases"
      centerVertically
      onClose={onClose}
      onMinimize={() => setMinimized(true)}
    >
      <div className="flex h-full flex-col pl-6 pr-4">
                <header className="flex flex-col gap-4 border-b border-white/30 py-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex-1" />
            <div className="flex flex-wrap items-center justify-end gap-2">
              <div className="flex items-center gap-2 rounded-full bg-white/70 px-3 py-2 text-slate-500 shadow-inner ring-1 ring-white/60">
                <span className="msr msr-thin text-[13.6px] text-slate-500">search</span>
                <input
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="Rechercher une catégorie..."
                  className="w-[130px] bg-transparent text-[10.2px] text-slate-700 placeholder-slate-400 outline-none md:w-[160px] lg:w-[190px]"
                />
              </div>
              <div className="relative" ref={filtersRef}>
                <button
                  type="button"
                  onClick={() => {
                    if (!filtersOpen) updateFilterPopoverCoords()
                    setFiltersOpen((openState) => !openState)
                  }}
                  aria-haspopup="true"
                  aria-expanded={filtersOpen}
                  className={filterButtonClassName}
                >
                  <svg
                    viewBox="0 0 20 20"
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M3 6h14M6 10h8M8 14h4" />
                  </svg>
                  <span>Filtrer</span>
                  {hasActiveFilters && (
                    <span
                      data-filter-count
                      className="ml-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-emerald-500 text-white text-[8.5px] leading-none px-1"
                    >
                      {activeFiltersCount}
                    </span>
                  )}
                </button>
              </div>
              <button
                type="button"
                onClick={openAddExpenseDialog}
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-2 text-[10.2px] font-semibold text-white shadow-sm transition hover:bg-emerald-500 active:bg-emerald-600/90 focus:outline-none focus:ring-2 focus:ring-emerald-400/40"
              >
                <svg
                  viewBox="0 0 16 16"
                  className="h-3.5 w-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M8 3v10M3 8h10" />
                </svg>
                Nouvelle dépense
              </button>
              <div className="flex items-center gap-2 rounded-full bg-white/70 px-1 py-1 shadow-inner ring-1 ring-white/60">
                {([
                  { id: 'month', label: 'Mensuel' },
                  { id: 'quarter', label: 'Trimestriel' },
                  { id: 'year', label: 'Annuel' },
                ] as const).map((option) => {
                  const isActive = planningHorizon === option.id
                  return (
                    <button
                      key={option.id}
                      onClick={() => setPlanningHorizon(option.id)}
                      className={`h-8 px-4 rounded-full text-[10.2px] transition ${
                        isActive ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:bg-black/5'
                      }`}
                    >
                      {option.label}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <SummaryTile
              title="Budget planifié"
              value={`€ ${formatFr(totalBudget * horizonMultiplier, 2)}`}
              subtitle={`Périmètre global • ${planningHorizon === 'month' ? '1 mois' : planningHorizon === 'quarter' ? '3 mois' : '12 mois'}`}
              tone="emerald"
            />
            <SummaryTile
              title="Dépenses engagées"
              value={`€ ${formatFr(totalActual * horizonMultiplier, 2)}`}
              subtitle="Données renseignées manuellement"
              tone="amber"
            />
            <SummaryTile
              title="Capacité restante"
              value={`€ ${formatFr((totalBudget - totalActual) * horizonMultiplier, 2)}`}
              subtitle="À répartir entre les prochaines priorités"
              tone="slate"
            />
          </div>
        </header>

        <div className="flex flex-1 flex-col py-4 overflow-hidden">
          <div className="flex-1 overflow-hidden rounded-3xl bg-white/65 p-4 shadow-xl ring-1 ring-white/60">
            <div className="flex h-full flex-col rounded-2xl bg-white/80 shadow-inner ring-1 ring-white/60">
              <div className="flex items-center justify-between border-b border-white/60 px-5 py-3">
                <div className="text-[11px] uppercase tracking-wide text-slate-500">Historique des dépenses</div>
                <div className="rounded-full bg-emerald-50 px-3 py-1 text-[9.35px] text-emerald-600 shadow">
                  {filteredCategories.length} entrées
                </div>
              </div>
              <div className="flex-1 overflow-hidden">
                <div className="h-full overflow-auto">
                  <table className="w-full table-fixed text-[7.65px] leading-[11.5px]">
                    <colgroup>
                      <col className="w-[26%]" />
                      <col className="w-[18%]" />
                      <col className="w-[14%]" />
                      <col className="w-[14%]" />
                      <col className="w-[14%]" />
                      <col className="w-[14%]" />
                    </colgroup>
                    <thead className="sticky top-0 bg-white/90 text-[7.65px] uppercase tracking-[0.18em] text-slate-400 backdrop-blur">
                      <tr>
                        <th className="px-4 py-3 text-left font-semibold">Dépense</th>
                        <th className="px-3 py-3 text-left font-semibold">Famille</th>
                        <th className="px-3 py-3 text-left font-semibold">Cadence</th>
                        <th className="px-3 py-3 text-left font-semibold">Nature</th>
                        <th className="px-3 py-3 text-left font-semibold">Budget mensuel</th>
                        <th className="px-3 py-3 text-left font-semibold">Dépenses réelles</th>
                                              </tr>
                    </thead>
                    <tbody className="text-slate-700">
                      {filteredCategories.map((category) => {
                        const family = families.find((fam) => fam.id === category.familyId)
                        const budgetValue = budgetByCategory[category.id] ?? category.defaultBudget ?? 0
                        const actualValue = actualByCategory[category.id] ?? category.defaultActual ?? 0
                        return (
                          <tr key={category.id} className="align-middle transition hover:bg-emerald-50/40">
                            <td className="border-b border-white/60 px-4 py-3">
                              <div className="flex items-center gap-2 text-[7.8px] font-semibold text-slate-800">
                                <span>{category.name}</span>
                                {category.isCustom && (
                                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[8.5px] font-medium text-emerald-600">
                                    Nouveau
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 text-[6.15px] uppercase tracking-wide text-slate-400">
                                {category.kpi}
                              </div>
                            </td>
                            <td className="border-b border-white/60 px-3 py-3">
                              <span className="inline-flex items-center gap-2 text-[7.65px]">
                                <span
                                  className={`h-2.5 w-2.5 rounded-full ${family?.colorClass ?? 'bg-slate-400'}`}
                                  aria-hidden="true"
                                />
                                <span className="truncate">{family?.label ?? '—'}</span>
                              </span>
                            </td>
                            <td className="border-b border-white/60 px-3 py-3 text-[7.65px] text-slate-600">
                              {category.cadence}
                            </td>
                            <td className="border-b border-white/60 px-3 py-3 text-[7.65px] text-slate-600">
                              {category.impact}
                            </td>
                            <td className="border-b border-white/60 px-3 py-3">
                              <NumberInput
                                value={budgetValue}
                                onChange={(value) =>
                                  setBudgetByCategory((prev) => ({
                                    ...prev,
                                    [category.id]: Math.max(0, value),
                                  }))
                                }
                                className="h-6 w-full rounded-full border border-slate-200 bg-white px-2 text-[6.5px] text-slate-800 shadow-inner focus:border-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-200/60"
                                decimals={2}
                                min={0}
                              />
                            </td>
                            <td className="border-b border-white/60 px-3 py-3">
                              <NumberInput
                                value={actualValue}
                                onChange={(value) =>
                                  setActualByCategory((prev) => ({
                                    ...prev,
                                    [category.id]: Math.max(0, value),
                                  }))
                                }
                                className="h-6 w-full rounded-full border border-slate-200 bg-white px-2 text-[6.5px] text-slate-800 shadow-inner focus:border-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-200/60"
                                decimals={2}
                                min={0}
                              />
                            </td>
                          </tr>
                        )
                      })}
                      {!filteredCategories.length && (
                        <tr>
                          <td colSpan={7} className="px-5 py-6 text-center text-[10.2px] text-slate-500">
                            Aucun poste budgétaire ne correspond à la sélection courante.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>

        {filtersOpen && filterPopoverMetrics &&
          createPortal(
            (() => {
              const { buttonScale, buttonBox, anchorRect, buttonStyles, badgeStyles, popoverLeft, popoverTop } =
                filterPopoverMetrics
              const hasScale =
                Math.abs(buttonScale.x - 1) > 0.001 || Math.abs(buttonScale.y - 1) > 0.001
              return (
                <>
                  <div
                    className="fixed inset-0 z-[110] bg-slate-900/15 supports-[backdrop-filter]:bg-slate-900/10 backdrop-blur-[9px] backdrop-saturate-125 backdrop-contrast-90 backdrop-brightness-105"
                    onClick={() => setFiltersOpen(false)}
                  />
                  <div
                    className="fixed z-[122]"
                    style={{
                      left: anchorRect.left,
                      top: anchorRect.top,
                      width: buttonBox.width,
                      height: buttonBox.height,
                      transform: hasScale ? `scale(${buttonScale.x}, ${buttonScale.y})` : undefined,
                      transformOrigin: hasScale ? 'top left' : undefined,
                    }}
                  >
                    <button
                      type="button"
                      className={`${filterButtonClassName} w-full h-full justify-center`}
                      style={{
                        fontSize: buttonStyles?.fontSize,
                        lineHeight: buttonStyles?.lineHeight,
                        gap: buttonStyles?.gap,
                        paddingTop: buttonStyles?.paddingTop,
                        paddingBottom: buttonStyles?.paddingBottom,
                        paddingLeft: buttonStyles?.paddingLeft,
                        paddingRight: buttonStyles?.paddingRight,
                        borderRadius: buttonStyles?.borderRadius,
                      }}
                      onClick={() => setFiltersOpen(false)}
                    >
                      <svg
                        viewBox="0 0 20 20"
                        className="w-4 h-4"
                        style={{
                          width: buttonStyles?.iconWidth,
                          height: buttonStyles?.iconHeight,
                        }}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M3 6h14M6 10h8M8 14h4" />
                      </svg>
                      <span style={{ fontSize: buttonStyles?.fontSize }}>Filtrer</span>
                      {hasActiveFilters && (
                        <span
                          data-filter-count
                          className="ml-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-emerald-500 text-white text-[8.5px] leading-none px-1"
                          style={{
                            fontSize: badgeStyles?.fontSize,
                            lineHeight: badgeStyles?.lineHeight,
                            paddingInline: badgeStyles?.paddingInline,
                            paddingLeft: badgeStyles?.paddingLeft,
                            paddingRight: badgeStyles?.paddingRight,
                            minWidth: badgeStyles?.minWidth,
                            height: badgeStyles?.height,
                            borderRadius: badgeStyles?.borderRadius,
                          }}
                        >
                          {activeFiltersCount}
                        </span>
                      )}
                    </button>
                  </div>
                  <div
                    ref={filterPopoverRef}
                    className="pointer-events-auto fixed z-[120] w-[360px] origin-top -translate-x-1/2 scale-[0.96] rounded-3xl bg-white/80 p-5 text-slate-800 shadow-[0_32px_80px_-32px_rgba(15,23,42,0.55)] ring-1 ring-black/5 backdrop-blur-2xl flex flex-col gap-5"
                    style={{ left: popoverLeft, top: popoverTop }}
                  >
                    <div className="max-h-[380px] w-full space-y-5 overflow-y-auto pr-1.5">
                      <section className="space-y-2.5">
                        <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                          Familles de dépenses
                        </p>
                        <div className="flex flex-wrap justify-center gap-3 rounded-[28px] border border-slate-200/80 bg-white/75 px-4 py-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]">
                          {families.map((family) => {
                            const active = filters.families.includes(family.id)
                            return (
                              <button
                                type="button"
                                key={family.id}
                                onClick={() => toggleFilter('families', family.id)}
                                className={`${pillBaseClass} ${
                                  active
                                    ? 'border-emerald-300/80 bg-gradient-to-br from-emerald-50 via-emerald-50 to-emerald-100 text-emerald-700 shadow-[0_10px_24px_-12px_rgba(16,185,129,0.45)]'
                                    : 'border-transparent bg-white/70 text-slate-600 hover:border-emerald-200 hover:bg-emerald-50/60 hover:text-emerald-600 hover:shadow-[0_12px_26px_-18px_rgba(148,163,184,0.8)]'
                                }`}
                              >
                                <span className="inline-flex items-center gap-2">
                                  <span className={`h-2.5 w-2.5 rounded-full ${family.colorClass}`} />
                                  <span className="max-w-[150px] truncate">{family.label}</span>
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      </section>

                      <section className="space-y-2.5">
                        <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                          Cadence
                        </p>
                        <div className="rounded-[28px] border border-slate-200/80 bg-slate-50/80 px-3.5 py-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)]">
                          <div className="flex max-h-[10.5rem] flex-col gap-2 overflow-y-auto pr-1">
                            {cadenceOptions.map((cadence) => {
                              const active = filters.cadence.includes(cadence)
                              return (
                                <button
                                  type="button"
                                  key={cadence}
                                  onClick={() => toggleFilter('cadence', cadence)}
                                  className={`${listButtonBaseClass} ${
                                    active
                                      ? 'border-emerald-300/80 bg-gradient-to-r from-emerald-50 via-emerald-50 to-emerald-100 text-emerald-700 shadow-[0_16px_36px_-20px_rgba(16,185,129,0.35)]'
                                      : 'border-transparent text-slate-600 hover:border-slate-200/80 hover:bg-white/90 hover:shadow-[0_14px_28px_-24px_rgba(148,163,184,0.9)]'
                                  }`}
                                >
                                  <span>{cadence}</span>
                                  <span className="text-[11px] text-slate-400">{CADENCE_HINTS[cadence]}</span>
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      </section>

                      <section className="space-y-2.5">
                        <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                          Nature du coût
                        </p>
                        <div className="grid gap-2 sm:grid-cols-3">
                          {impactOptions.map((impact) => {
                            const active = filters.impacts.includes(impact)
                            return (
                              <button
                                type="button"
                                key={impact}
                                onClick={() => toggleFilter('impacts', impact)}
                                className={`${pillBaseClass} ${
                                  active
                                    ? 'border-emerald-300/80 bg-gradient-to-br from-emerald-50 via-emerald-50 to-emerald-100 text-emerald-700 shadow-[0_12px_28px_-16px_rgba(16,185,129,0.35)]'
                                    : 'border-transparent bg-white/70 text-slate-600 hover:border-emerald-200 hover:bg-emerald-50/60 hover:text-emerald-600 hover:shadow-[0_14px_28px_-20px_rgba(148,163,184,0.8)]'
                                }`}
                              >
                                <span className="flex flex-col items-center gap-1">
                                  <span className="text-[12px] font-semibold">{impact}</span>
                                  <span className="text-[10px] text-slate-400">{IMPACT_HINTS[impact]}</span>
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      </section>
                    </div>
                    <div className="flex items-center justify-between text-[9.35px] text-slate-500">
                      <button
                        type="button"
                        onClick={() => {
                          clearFilters()
                        }}
                        className={`rounded-full px-3 py-1.5 font-semibold transition ${
                          hasActiveFilters
                            ? 'text-emerald-600 hover:text-emerald-500'
                            : 'text-slate-300 cursor-not-allowed'
                        }`}
                        disabled={!hasActiveFilters}
                      >
                        Effacer tous les filtres
                      </button>
                      <button
                        type="button"
                        onClick={() => setFiltersOpen(false)}
                        className="rounded-full bg-emerald-100 px-3 py-1.5 font-semibold text-emerald-700 transition hover:bg-emerald-200"
                      >
                        Fermer
                      </button>
                    </div>
                  </div>
                </>
              )
            })(),
            document.body
          )}
        </div>
      {addExpenseOpen && addExpenseDraft && (
        <AddExpenseDialog
          draft={addExpenseDraft}
          error={addExpenseError}
          onCancel={closeAddExpenseDialog}
          onSubmit={handleAddExpenseSubmit}
          onChange={handleAddExpenseDraftChange}
          families={families}
          cadenceOptions={cadenceOptions}
          impactOptions={impactOptions}
        />
      )}
    </MacWindow>
  )
}

type SummaryTone = 'emerald' | 'amber' | 'slate'

function SummaryTile({
  title,
  value,
  subtitle,
  tone,
}: {
  title: string
  value: string
  subtitle: string
  tone: SummaryTone
}) {
  const toneClasses: Record<SummaryTone, string> = {
    emerald: 'from-emerald-500/90 via-emerald-600/90 to-emerald-700/90 text-white',
    amber: 'from-amber-400/90 via-amber-500/90 to-amber-600/90 text-amber-950',
    slate: 'from-slate-200/90 via-slate-100/90 to-white/90 text-slate-700',
  }
  return (
    <div className={`rounded-3xl bg-gradient-to-br px-5 py-4 shadow-xl ${toneClasses[tone]}`}>
      <div className="text-[11px] uppercase tracking-wide opacity-70">{title}</div>
      <div className="text-[20px] font-semibold">{value}</div>
      <div className="text-[11px] opacity-80">{subtitle}</div>
    </div>
  )
}

type AddExpenseDialogProps = {
  draft: ExpenseDraft
  error: string | null
  onChange: (patch: Partial<ExpenseDraft>) => void
  onCancel: () => void
  onSubmit: () => void
  families: ExpenseFamily[]
  cadenceOptions: ExpenseCategory['cadence'][]
  impactOptions: ExpenseCategory['impact'][]
}

function AddExpenseDialog({
  draft,
  error,
  onChange,
  onCancel,
  onSubmit,
  families,
  cadenceOptions,
  impactOptions,
}: AddExpenseDialogProps) {
  const familyOptions = useMemo(
    () => [
      ...families.map((family) => ({ value: family.id, label: family.label })),
      { value: CUSTOM_FAMILY_ID, label: 'Autre' },
    ],
    [families]
  )
  const cadenceChoices = useMemo(
    () => cadenceOptions.map((option) => ({ value: option, label: option })),
    [cadenceOptions]
  )
  const impactChoices = useMemo(
    () => impactOptions.map((option) => ({ value: option, label: option })),
    [impactOptions]
  )
  const isCustomFamily = draft.familyId === CUSTOM_FAMILY_ID

  if (typeof document === 'undefined') return null

  return createPortal(
    <div className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-900/35 backdrop-blur-sm">
      <div className="w-[520px] rounded-3xl bg-white/95 p-6 shadow-[0_32px_80px_-24px_rgba(15,23,42,0.35)] ring-1 ring-slate-200/60">
        <form
          className="space-y-5"
          onSubmit={(event) => {
            event.preventDefault()
            onSubmit()
          }}
        >
          <div className="space-y-1">
            <h2 className="text-[16px] font-semibold text-slate-900">Nouvelle dépense</h2>
            <p className="text-[12px] text-slate-500">
              Ajoutez un poste personnalisé pour affiner votre suivi budgétaire.
            </p>
          </div>

            <div className="grid gap-4">
              <div>
                <label className="block pl-2 text-[9.35px] uppercase tracking-wide text-slate-500">Nom de la dépense</label>
              <input
                value={draft.name}
                onChange={(event) => onChange({ name: event.target.value })}
                className="mt-1 w-full rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-[11.05px] text-slate-800 shadow-inner focus:border-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-200/60"
                placeholder="Ex : Campagne influence Ramadan"
                autoFocus
              />
            </div>

            <div className="grid gap-3 md:grid-cols-12">
              <div className="md:col-span-6">
                <label className="block pl-2 text-[9.35px] uppercase tracking-wide text-slate-500">Famille</label>
                <Select
                  value={draft.familyId}
                  onChange={(value) => {
                    if (value === CUSTOM_FAMILY_ID) {
                      onChange({ familyId: value })
                      return
                    }
                    onChange({ familyId: value, customFamilyLabel: '' })
                  }}
                  options={familyOptions}
                  placeholder="Sélectionner…"
                  className="mt-1 h-[42px] rounded-2xl text-[10.2px]"
                />
                {isCustomFamily && (
                  <input
                    value={draft.customFamilyLabel}
                    onChange={(event) => onChange({ customFamilyLabel: event.target.value })}
                    className="mt-2 w-full rounded-2xl border border-slate-200 bg-white px-4 py-2 text-[10.2px] text-slate-700 shadow-inner focus:border-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-200/60"
                    placeholder="Nom de la nouvelle famille"
                  />
                )}
              </div>
              <div className="md:col-span-3">
                <label className="block pl-2 text-[9.35px] uppercase tracking-wide text-slate-500">Cadence</label>
                <Select
                  value={draft.cadence}
                  onChange={(value) => onChange({ cadence: value as ExpenseCategory['cadence'] })}
                  options={cadenceChoices}
                  placeholder="Sélectionner…"
                  className="mt-1 h-[42px] rounded-2xl text-[10.2px]"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block pl-2 text-[9.35px] uppercase tracking-wide text-slate-500">Nature</label>
                <Select
                  value={draft.impact}
                  onChange={(value) => onChange({ impact: value as ExpenseCategory['impact'] })}
                  options={impactChoices}
                  placeholder="Sélectionner…"
                  className="mt-1 h-[42px] rounded-2xl text-[10.2px]"
                />
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="block pl-2 text-[9.35px] uppercase tracking-wide text-slate-500">Budget mensuel</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={draft.budget}
                  onChange={(event) => onChange({ budget: Number(event.target.value) })}
                  className="mt-1 w-full rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-[11.05px] text-slate-800 shadow-inner focus:border-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-200/60"
                />
              </div>
              <div>
                <label className="block pl-2 text-[9.35px] uppercase tracking-wide text-slate-500">Dépenses réelles</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={draft.actual}
                  onChange={(event) => onChange({ actual: Number(event.target.value) })}
                  className="mt-1 w-full rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-[11.05px] text-slate-800 shadow-inner focus:border-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-200/60"
                />
              </div>
            </div>

            <div>
              <label className="block pl-2 text-[9.35px] uppercase tracking-wide text-slate-500">Description</label>
              <textarea
                rows={3}
                value={draft.description}
                onChange={(event) => onChange({ description: event.target.value })}
                className="mt-1 w-full rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-[11.05px] text-slate-800 shadow-inner focus:border-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-200/60"
                placeholder="Précisez le périmètre et les livrables attendus."
              />
            </div>

          </div>

          {error && (
            <div className="rounded-2xl bg-rose-50 px-3 py-2 text-[10.2px] text-rose-600 shadow-inner">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-full px-4 py-2 text-[10.2px] font-medium text-slate-500 hover:bg-slate-100"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="rounded-full bg-emerald-600 px-4 py-2 text-[10.2px] font-semibold text-white shadow-sm transition hover:bg-emerald-500"
            >
              Ajouter la dépense
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  )
}
