# Sabaya Desktop UI Reference

## 1. Vue globale du bureau
- L'application s'ouvre sur un bureau macOS-like avec un dock fixe au bas de l'écran (Accueil, Contacts, Catalogue, Inventaire, Achats, Factures, Rapports, Finances, Caisse, Paramètres) et un bouton pour Sabaya Copilot.
- Chaque module se lance dans une fenêtre flottante (barre titre avec boutons Fermer/Minimiser/Agrandir) à transparence configurable.
- Un champ "Posez une question à Sabaya Copilot" est présent en permanence; le bouton "Ouvrir Sabaya Copilot" ouvre une fenêtre dédiée.
- Les fonds d'écran proviennent d'un stockage Supabase et peuvent être remplacés depuis Paramètres ▸ Fond d'écran.

## 2. Accueil (Dashboard)
- Fenêtre nommée « Accueil » censée afficher des indicateurs (KPI financiers, cartes?) mais renvoie actuellement l'état d'erreur `Impossible de charger les indicateurs pour le moment.` avec un CTA "Réessayer".
- Implique l'existence d'une source KPI (ventes, trésorerie, inventaire) chronométrée.

## 3. Contacts
- Barre d'actions : filtres de segments (Tous, Clients, Fournisseurs, Équipe), Export Excel (icône), menu Filtrer (non déroulé), bouton "Nouveau Contact" et barre de recherche.
- Tableau listant les contacts avec colonnes `Nom`, `Société`, `Catégorie`, `Téléphone`, `Email`, `Actions`.
  - Catégories observées : Équipe, Fournisseurs, Grossistes, Consignation, Prestataire, E-commerce, Beauty.
  - Actions disponibles : `Voir`, `Modifier`, `Supprimer` (pas d'affichage détaillé actuellement lorsque « Voir » est utilisé).
  - Données présentes indiquent la nécessité de stocker multi numéros + emails, voire champs optionnels (certains emails manquants).
- Dialogue « Nouveau contact » :
  - Champs : Nom (texte), Société (texte), Catégorie (liste déroulante pré-sélectionnée `E-commerce`), Téléphone (masqué `+212`), Email, Fonction (sélecteur "Sélectionner…"), ICE, Ville, Situation initiale (MAD) avec bouton "Basculer signe" pour montant positif/négatif, Adresse multiline.
  - Boutons `Annuler` / `Enregistrer`.
  - Le placeholder ICE + ville impliquent un profil B2B complet.

## 4. Catalogue
- Tabs `Produits` / `Packs`.
- Barre supérieure : bouton "Nouveau produit" (ou "Nouveau pack" après avoir basculé l'onglet), menu "Filtrer les produits" (non déroulé), recherche.
- Carte produit par article : image, nom, sous-titre (volume), prix TTC (ex: 119,00 DH). Chaque carte expose trois actions :
  - `Modifier le produit` (ouvre formulaire complet avec bouton "Supprimer" et photo recadrable).
  - `Voir les statistiques du produit` (bouton inerte pour l'instant).
  - `Afficher les détails du produit` (affiche le même formulaire peuplé avec données existantes).
- Formulaire produit (création) :
  - Informations générales : photo (upload + preview + bouton "Recadrer" en mode édition), nom interne, nom Shopify, alias Shopify multiples (champ + bouton Ajouter + rappel d'usage pour synchronisation), prix TTC (formaté), code barre, catégorie (ex. `Soins visage`), fournisseur (liste `Choisir un fournisseur…`).
  - Alertes de stock par dépôt : Sabaya, Charifa Beauty, Consignations, Shopify Casa, Shopify Tétouan (champs numériques type spinbutton).
  - Boutons `Annuler` / `Enregistrer`.
  - En mode édition : bouton `Supprimer`, photo existante, catégories réelles (`Soins corps`, etc.).
- Vue `Packs` :
  - Tuiles par pack (Pack Royal Caresse, Pack Royal Sérénité, Pack Soin Corps, packs Shopify...) avec prix affiché et menu d'actions intégré.
  - Quick actions visibles sur chaque tuile : `Voir la composition du pack` (hover) et `Modifier le pack`.
  - Bouton "Nouveau pack" ouvre un formulaire dédié comprenant :
    - **Informations générales** : Photo (upload + état "Aucune image" + bouton "Recadrer" dès qu'un visuel est présent), Nom du pack, Nom du pack Shopify (placeholder informative), Prix du pack (saisie libre initialisée à `0,00`), champs en lecture seule `Prix normal` et `Remise` recalculés automatiquement en fonction des produits inclus (ex : 238,00 DH et 100,0 % quand deux lignes identiques sont ajoutées). `Remise` = 1 − (Prix pack / Prix normal).
    - **Composition du pack** : bouton `Ajouter un produit` clonant les lignes. Chaque ligne affiche un bouton de sélection indiquant le nom interne + l'alias Shopify (`Soin Douche Sérénité · Shopify: ...`), un champ `Quantité` numérique (défaut 1) et un bouton `Retirer le produit du pack` (désactivé tant qu'une seule ligne est présente). Le `Prix normal` se base sur la somme des prix catalogue des produits sélectionnés.
    - Actions finales `Annuler` / `Enregistrer`.
  - Édition d'un pack existant charge la même structure mais pré-remplie avec tous les articles du bundle (Soin Douche, Gommage, Cocon de Soie, Huile, Brume...). La photo actuelle est affichée avec un bouton `Recadrer`, les boutons `Supprimer` et `Enregistrer` sont disponibles en bas.
- Implications données : entités Produit, Catégorie, Fournisseur, AliasShopify, AlertThreshold par dépôt, Pack + table pivot PackItems (produit, quantité, ordre), champs dérivés (prix normal, remise) stockés ou recalculés.

## 5. Inventaire
- Tabs : `Stock`, `Arrivages`, `Mouvements`, `Transferts`, `Ajustement` (ces trois derniers réutilisent encore la grille d'arrivages ⇒ à implémenter).
- Filtres latéraux : sélection du dépôt (Global, Sabaya, Charifa Beauty, Consignations, Shopify Casa/Tétouan). Recherche.
- Cartes KPI visibles sur Stock : Ruptures, Alertes, Coût total, Valeur théorique, Bénéfices théoriques, Marge théorique.
- Table `Stock` : colonnes Image, Nom, Catégorie, Alerte (seuil), Stock (quantité), Coût (actuellement `—`), Prix (vente). Exemples : Soin Douche Sérénité (stock 1 027), Eyeshadow Palette (alerte 200, stock 1 029).
- Tab `Arrivages` :
  - Barre d'états (Retours, Brouillons, Commandes, Avances, Payées, Validées) avec compteurs.
  - Actions : bouton Filtrer (menu), "Nouvel arrivage", recherche.
  - Tableau : Date, État (ex. Validée), Produit, Fournisseur, Quantité, Coût (souvent `—`), Actions `Modifier l'arrivage` / `Supprimer l'arrivage`.
  - Liste historique contenant plusieurs entrées datées du 14 nov. 2025.
- Dialogue « Nouvel arrivage » :
  - Type (Commande fournisseur vs Retour), Étape (Brouillon), sélection produit (ex « Soin Douche Sérénité · Soins corps »), fournisseur (message "Ajoutez des fournisseurs dans Contacts" si vide), Référence commande (auto-générée), répartition par dépôt (Sabaya, Charifa Beauty, Consignations, Shopify Casa, Shopify Tétouan) avec total unités, calcul du coût (coût unitaire + total estimé), champs Action `Annuler` / `Enregistrer`.
- Tabs `Mouvements` / `Transferts` / `Ajustement` : interface affichée identique à Arrivages pour l'instant (grille + boutons) ⇒ ces modules devront avoir leurs grilles et workflows propres (non encore visibles).

## 6. Achats
- Bandeau synthèse : 
  - Recherche, menu Filtrer, bouton "Nouvelle dépense" (aucun dialogue ne s'ouvre actuellement), boutons période (Mensuel/Trimestriel/Annuel).
  - KPI : Budget planifié (64 200 € sur 1 mois), Dépenses engagées (59 215 €), Capacité restante (4 985 €).
- Section "Historique des dépenses" : 41 entrées, table colonnes `Dépense`, `Famille`, `Cadence`, `Nature`, `Budget mensuel`, `Dépenses réelles`.
  - Chaque ligne montre aussi un indicateur (ex « COÛT MATIÈRE / CA », "PART DES BASES..."), la famille (Production & matières, Conformité & qualité, Packaging & identité, Support & opérations, Transport & logistique...), cadence (Mensuel/Ponctuel/Trimestriel/Annuel), nature (Variable/Fixe/Investissement) et deux champs numériques pré-remplis (budget vs réel) en Euros.
- Nécessite une table BudgetCategories avec métadonnées (intitulé, métrique associée, famille, cadence, nature) + mesures réelles.

## 7. Factures
- Modes : `Ventes caisse` (par défaut) et `Facture vierge` (bouton). Recherche d'une vente existante (placeholder "Numéro, client, montant..."). Message d'erreur actuel (« Impossible de récupérer les ventes de la caisse... »).
- Navigation multi-étapes (Étape précédente / Étape suivante) → flux d'édition.
- Panneau de totaux : Total TTC estimé (0,00 MAD).
- Formulaire "Informations facture" :
  - Numéro auto (`CB-20251115-2780`), date d'émission, date d'échéance (sélecteurs calendaires), Conditions de paiement (texte), import signature, import cachet (input file).
- Section Client : Nom/Raison sociale, Société optionnelle, Adresse (textarea), Téléphone, Email, ICE.
- Absence temporaire des lignes produits/paiements ⇒ probable étape suivante non accessible sans vente source.

## 8. Rapports & Finances
- Cliquer sur les icônes n'ouvre aucune fenêtre actuellement. Modules probablement prévus mais non rendus ⇒ à confirmer (peut-être restreints par rôle?).

## 9. Caisse (Point de Vente)
- Barre supérieure : sélection du dépôt (`inventory_2 Sabaya`, `storefront Charifa Beauty`, `assignment_return Consignations`, `shopping_bag Shopify Casa`, `shopping_bag Shopify Tétouan`), ce qui reconfigure toute la fenêtre.
- Trois sous-onglets (selon le dépôt) :
  1. **Point de Vente** (présent pour Sabaya & Charifa)
     - Colonne gauche "Panier" :
       - Client obligatoire (`* Client`) avec bouton "Nouveau" (ouverture non observée) et recherche (ouvre la sélection de contacts).
       - Remise (%) (spinbutton 0-100), commentaire libre.
       - Totaux automatiques : Sous-total, Remise manuelle, Total, Total à encaisser (DH) + bouton `delete` (vider) et `Encaisser` (désactivé si panier vide).
       - Modes de paiement : Sabaya propose `Espèces`, `Virement`, `Chèque`, alors que Charifa propose `Espèces`, `Carte`, `Virement` (sans chèque).
     - Colonne centrale : barre "Rechercher un produit...", cartes KPI (Solde caisse, Ventes du jour, Transactions) et liste produits (`Chargement des produits...` dans l'état actuel).
  2. **Transactions** (Sabaya & Charifa)
     - Recherche "Rechercher une transaction...", les mêmes KPI et une grille `Chargement des transactions...` (à brancher sur l'historique).
  3. **Gestion Caisse** (Sabaya & Charifa)
     - Sabaya : cartes KPI (solde caisse, ventes du jour, transactions) suivies d'un bloc `Caisse fermée` où l'on saisit le `Solde d'ouverture (DH)` avant de cliquer `Ouvrir la caisse` (bouton désactivé tant que l'entrée n'est pas valide).
     - `Rapports de caisse` : historique détaillé avec date/heure, montants `Ouverture`, `Attendu`, `Réel`, `Écart` coloré et champ `Notes` (ex : \"houlala\"). Sert d'audit des écarts journaliers.
- Vues spécifiques par dépôt :
  - **inventory_2 Sabaya** : interface complète POS + onglets ci-dessus, KPI journaliers préremplis (ex. Ventes du jour 2 048,14 DH, 11 transactions).
  - **storefront Charifa Beauty** : mêmes onglets mais KPI à zéro, paniers et paiements alignés sur le retail physique Charifa (paiement par carte), placeholders `Client` sans astérisque.
  - **assignment_return Consignations** :
    - Liste de partenaires consignataires (Lilook, Maison Bissam, etc.) accessible via `* Client / Contact`.
    - Après sélection d'un client, la fenêtre se divise en deux blocs : à droite un encart `Stock prêté` récapitule les articles déjà déposés (quantité, valeur, statut "Jamais déclaré"), à gauche un bandeau KPI (Stock prêté au coût, CA mensuel, CA moyen 6 mois, Reste à payer).
    - Onglet **Prêt de produits** : grille de produits/packs avec prix TTC, stock disponible, badges `PACK` et contrôles `- 1 +` pour ajuster le prêt; recherche "Nom, code-barres ou catégorie..." en haut. Chaque ajout alimente un tableau tampon (stock prêté en attente) sans impacter immédiatement le stock consignation global.
    - Onglet **Inventaire** : pour chaque article prêté on renseigne `Stock prêté`, `Stock réel`, `Vendu`, `Remise (%)` tout en conservant le prix catalogue. Un bloc `Récapitulatif` agrège Articles vendus / Valeur / Remise, propose de choisir un mode de paiement (Espèces, Carte, Virement, Autre), d'indiquer le `Total payé` et le `Reste à payer`, puis de `Sauvegarder`. Cette sauvegarde enregistre l'encaissement sur une caisse dédiée consignation et décrémente le stock global en fonction des pièces manquantes.
    - Objectif : suivre les dépôts chez les partenaires, gérer un tampon de prêts en cours et déclarer/encaisser périodiquement les ventes réalisées.
  - **Shopify Casa / Shopify Tétouan** : la fenêtre se transforme en dashboard Shopify :
    - Bandeau `SHOPIFY` avec "Synchronisation automatique active", bouton `Synchronisation…` (désactivé) et explication "Commandes synchronisées automatiquement depuis Shopify..."
    - Filtres de période (7/30/90 jours ou DateTime custom), bouton `Appliquer`.
    - KPIs dédiés : Chiffre d'affaires, Frais de livraison, Net hors livraison, Commandes, Panier moyen, Livraison moyenne, liste "Transactions récentes" et rapports exportables (`file_download Exporter (.xlsx)` désactivé pour l'instant).
    - Messages "Chargement des commandes Shopify…" / "Calcul des statistiques…" indiquent des requêtes différées. Une option de paramétrage définit si ces rapports sont historisés ou recalculés à la volée.
- Implications : tables pour Dépôts (POS) avec type de workflow (physique, consigne, Shopify), Panier courant (lignes, remises, commentaires), Transactions journalisées, Sessions caisse (ouverture/fermeture), Connecteurs Shopify (commandes importées + statistiques), Contacts consignataires, Stock tampon des prêts consignation.

## 10. Paramètres
- Navigation latérale + bouton global "Se déconnecter".
- Sections :
  - **Apparence** : curseur discret (boutons) pour régler la transparence (`Très faible` → `Très élevée`).
  - **Fond d'écran** : upload multiples (sélection de fichiers, bouton "Ajouter des fonds d'écran", aperçu des fonds avec état "Actif").
  - **Utilisateur** : adresse mail, import avatar, bouton "Importer", rappel formats, champ upload, section "Changer le mot de passe" (nouveau + confirmation + `Mettre à jour`). Bouton `Se déconnecter`.
  - **Notifications** : placeholder "Définissez les préférences... (À venir)".
  - **Documents** : placeholder sur les chemins d'export.
  - **Admin** : module d'administration des rôles.
    - Rappel "0 comptes enregistrés" (=> table Users).
    - Boutons pour rafraîchir la liste, ajouter un utilisateur, message "Chargement de l'équipe…".
    - Onglets de rôles (Admin, Global Manager, Beauty Center Manager) avec synchronisation Supabase.
    - Fiches module (Point de vente, Sabaya Copilot, Accueil, Catalogue, Achats, Rapports, Finances, Inventaires - opérations/valorisation/KPI) chacune avec icône, description, criticité et interrupteur (tous `checked` mais grisés pour Admin).
    - Avertissements "Les changements sont remontés dans Supabase dès l’enregistrement".
    - Bloc "Bonnes pratiques" (liste) et "Historique des ajustements" (journal des modifications). Bouton export désactivé.

## 11. Sabaya Copilot
- Fenêtre accessible via le dock ou le bouton fixe.
- Interface minimaliste : titre, textarea "Écrivez votre message…", bouton `Envoyer` (désactivé tant que champ vide).
- L'historique n'est pas affiché dans l'état actuel.
- Champs d'entrée persistent en bas du bureau même lorsque la fenêtre n'est pas ouverte.

## 12. Modules non observés ou incomplets
- Rapports & Finances : icônes inactives → besoin de clarifier si c'est volontaire (droits) ou non implémenté.
- Boutons "Voir les statistiques du produit", "Nouvelle dépense", filtres avancés (Contacts, Inventaire, Achats) ne génèrent aucune UI.
- Tables "Mouvements", "Transferts", "Ajustement" réaffichent la même grille que les arrivages.

## 13. Entités & données implicites (synthèse)
| Domaine | Objets/Attributs visibles |
| --- | --- |
| Contacts | Personnes/entreprises avec nom, société, catégorie, téléphone, email, fonction, ICE, ville, adresse, solde initial (avec signe), statut (Équipe/Fournisseur/Consignation/etc.), actions CRUD. |
| Produits | Attributs: nom interne, nom Shopify, alias multiples, catégorie, fournisseur, prix TTC, code barre, photo, alertes par dépôt. |
| Dépôts | Sabaya, Charifa Beauty, Consignations, Shopify Casa, Shopify Tétouan (utilisés dans alertes, inventaire, POS, arrivages). |
| Inventaire | Stock par produit/dépôt, alert threshold, coût, prix; arrvages avec type, statut (Brouillon/Validée/Retours...), quantités, fournisseur, répartition par dépôt, coût unitaire/total. |
| Achats | Catégories budgetaires avec familles (Production & matières, Packaging & identité, etc.), cadence (Mensuel/Trimestriel/Annuel/Ponctuel), nature (Variable/Fixe/Investissement), montants budgétés vs réalisés, indicateurs métiers. |
| Factures | Métadonnées facture (numéro, dates, conditions, signature/cachet), client complet (adresse, ICE). Lignes et paiements non encore visibles. |
| POS | Clients associés, panier (lignes, remises, commentaire), modes de paiement, transactions journalières, sessions caisse (ouverture/fermeture avec montants attendus/réels/écart et notes), dépôts multiples. |
| Paramètres | Préférences interface, fonds d'écran (fichiers), profils utilisateur, rôles/modules + historique d'audit. |
| Copilot | Messages texte (chat) + états d'activation. |

## 14. Constat généraux pour la modélisation
1. **Multi-site obligatoire** : la plupart des modules manipulent des dépôts nommés de manière cohérente → prévoir table `warehouses` et clés étrangères dans produits, stocks, arrivages, POS.
2. **Catégories hiérarchisées** : Contacts et Produits utilisent des catégories textuelles prédéfinies; Achats possède des familles et métriques métiers.
3. **Synchronisation externe** : mentions explicites de Supabase (admin), Shopify (alias, boutiques Casa/Tétouan), Excel export et Sabaya Copilot.
4. **Workflows statuts** : Arrivages (Brouillon/Validée, Retours, Payées, Avances), Factures (étapes), Caisse (fermé/ouvert), Achats (planifié vs réalisé).
5. **Journaux/audit** : Admin affiche un historique détaillé → tables audit nécessaires.
6. **Assets** : Fonds d'écran, signatures, cachets, photos produits nécessitent stockage + métadonnées (chemins/URL Supabase).
