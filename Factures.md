# Mentions obligatoires sur une facture au Maroc

## 1. Mentions d’identification du vendeur  
- **Nom ou raison sociale complète**  
- **Adresse professionnelle complète**  
- **Forme juridique** (SARL, SA, etc.), le cas échéant  
- **Numéro d’identification fiscale (IF)** attribué par le service local des impôts  
- **Identifiant Commun de l’Entreprise (ICE)** :contentReference[oaicite:0]{index=0}  
- **Numéro d’article d’imposition à la taxe professionnelle**, le cas échéant :contentReference[oaicite:1]{index=1}  
- **Numéro d’immatriculation au Registre du Commerce** ou équivalent pour les artisans, professions libérales, etc. :contentReference[oaicite:2]{index=2}

## 2. Mentions relatives à la facture  
- **Numéro unique de facture**, suivant une séquence chronologique continue (voir section « Numéro de facture »)  
- **Date d’émission de la facture**  
- **Date de l’opération** (livraison, prestation de service) — obligatoire si différente de la date d’émission :contentReference[oaicite:3]{index=3}  
- **Coordonnées complètes du client** :  
  - Nom ou raison sociale  
  - Adresse complète  
  - Identifiant fiscal ou ICE du client (pour client assujetti) :contentReference[oaicite:4]{index=4}  

## 3. Détails des biens ou services  
- **Désignation précise** des biens ou services fournis  
- **Quantité** et **unité de mesure**, le cas échéant :contentReference[oaicite:5]{index=5}  
- **Prix unitaire hors taxe (HT)**  
- **Remises, rabais ou ristournes** éventuels :contentReference[oaicite:6]{index=6}  
- **Montant total hors taxes (HT)**  
- **Taux et montant de la TVA**, ou mention d’exonération selon le régime applicable :contentReference[oaicite:7]{index=7}  
- **Montant total toutes taxes comprises (TTC)**  

## 4. Mentions relatives au paiement  
- **Mode de paiement** (virement, chèque, espèce, etc.)  
- **Délai de paiement convenu**  
- **Conditions de règlement** (escompte, acompte, etc.)  
- **Pénalités applicables en cas de retard**, si prévu contractuellement :contentReference[oaicite:8]{index=8}  

## 5. Mentions spécifiques selon le régime fiscal  
- Pour les entreprises **non assujetties à la TVA** :  
  - Mention obligatoire : *« TVA non applicable, article … »* (mention prévue selon le régime marocain équivalent) :contentReference[oaicite:9]{index=9}  
- Pour les **factures d’avoir ou rectificatives** :  
  - Référence obligatoire à la facture initiale (numéro et date) :contentReference[oaicite:10]{index=10}  
  - Inclusion des mêmes mentions obligatoires que sur une facture classique  

## 6. Références légales  
- **Article 145 du Code Général des Impôts (CGI)** – Obligation de mentionner l’ICE sur les factures ou les documents en tenant lieu. :contentReference[oaicite:11]{index=11}  
- Normes et circulaires locales relatives à la facturation au Maroc. :contentReference[oaicite:12]{index=12}  

## 7. Numéro de facture : règles et génération  
### 7.1 Règles générales  
- Le numéro de facture doit être **unique**, **séquentiel**, **chronologique** et **continu** : pas de saut dans la numérotation, pas de doublon. :contentReference[oaicite:13]{index=13}  
- Il doit être attribué **au moment de l’émission** de la facture : on ne peut rétroactivement émettre une facture avec un numéro antérieur en perturbant la suite. :contentReference[oaicite:14]{index=14}  
- Si plusieurs séries sont utilisées (par exemple, pour différents types d’activité ou lieux), chacune doit respecter les mêmes règles de suivi, tout en permettant des préfixes distincts pour éviter confusion. :contentReference[oaicite:15]{index=15}  

### 7.2 Méthode de génération  
Voici quelques méthodes courantes utilisées :  
- Format simple : `2025-001`, `2025-002`, … (année + numéro séquentiel)  
- Format avec préfixe activité/département : `VENTE-2025-001`, `SERV-2025-001`  
- Le logiciel de facturation peut générer automatiquement le numéro en fonction de la date, de la série, ou d’un compteur interne  
- En cas d’erreur ou d’annulation d’une facture, on émet une facture d’avoir ou un avoir spécifique, mais on ne replace pas un numéro dans la série précédente — la continuité reste impérative. :contentReference[oaicite:16]{index=16}  

### 7.3 Exemple concret  
Si une entreprise commence son exercice en 2025 :  
- Première facture : **2025-0001**  
- Deuxième facture : **2025-0002**  
- Si elle utilise une série produit export : **EXP-2025-0001**, puis **EXP-2025-0002**  
- En cas d’avoir lié à la facture “2025-0002”, l’avoir pourrait être numéroté “AV-2025-0001” (si série avoir) mais la série “2025-0003” ne doit pas être sauté.  

## 8. Mise en forme de la facture : emplacement des éléments sur la feuille  
Pour faciliter la lisibilité, la conformité et la traçabilité, voici une suggestion de mise en page classique :  

| Zone de la page | Contenu recommandé |
|-----------------|-------------------|
| **En-tête (haut gauche ou haut centre)** | Logo de l’entreprise, raison sociale, adresse complète, forme juridique, numéro RC ou équivalent |
| **En-tête haut droit** | Mention « FACTURE » (ou « FACTURE N° »), numéro de la facture (ex : 2025-0001), date d’émission |
| **Sous l’en-tête / à proximité** | Coordonnées client : nom ou raison sociale, adresse complète, ICE/IF du client (si applicable) |
| **Section “Vendeur” ou « Émetteur »** | Informations du vendeur : nom/raison sociale, adresse, ICE, IF, RC, etc. |
| **Corps de la facture (tableau central)** | Un tableau clair avec colonnes typiques : <br>- Désignation des biens/services <br>- Quantité <br>- Prix unitaire HT <br>- Remises éventuelles <br>- Montant HT <br>- Taux de TVA <br>- Montant TVA <br>- Montant TTC <br> |
| **Sous-total / Totaux (juste sous le tableau)** | Montant total HT, montant total TVA, montant total TTC |
| **Bas de page (pied de facture)** | Mode de paiement, date ou délai de paiement, conditions de règlement, pénalités de retard éventuelles <br>Mentions spécifiques (ex : « TVA non applicable, article … ») <br>Numéro d’article d’imposition à la taxe professionnelle, le cas échéant |
| **Mention légale ou note complémentaire** | Toute mention obligatoire ou spécifique liée au régime fiscal, à l’exonération, ou à la facturation électronique future, etc. |

### 8.1 Conseils pratiques de mise en page  
- Utiliser une police lisible (ex : 10-12pt), et des titres/sections bien différenciés  
- Veiller à ce que le numéro de facture et date soient bien visibles en haut à droite ou en lieu facilement repérable  
- Le tableau central doit être suffisamment large pour contenir toutes les colonnes sans que cela nuise à l’impression ou à la lisibilité  
- Garder un espace suffisant pour le pied de page (conditions de paiement)  
- Si la facture est longue (plusieurs pages), sur chaque page indiquer : numéro de facture, nom du client, et numéro de page (ex : « Facture 2025-0001 – page 1/2 »)  
- Conserver la facture sous forme électronique ou papier dans un format sécurisé, avec copie sauvegardée : l’enregistrement des factures est aussi une obligation.  

---

**Sources complémentaires :**
- JurisPro Maroc – Mentions obligatoires sur une facture. :contentReference[oaicite:17]{index=17}  
- « Numérotation de facture : les règles à suivre ». :contentReference[oaicite:18]{index=18}  
- Dolibarr Maroc – Guide facturation. :contentReference[oaicite:19]{index=19}  
- Gestipro – Gérer la facturation et la TVA au Maroc. :contentReference[oaicite:20]{index=20}  


