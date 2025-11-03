import ExcelJS from 'exceljs';

interface Contact {
  name: string;
  company?: string;
  category: string;
  phone?: string;
  email?: string;
  fonction?: string;
  ice?: string;
  ville?: string;
  situation?: string;
  created_at?: string;
}

export async function exportContactsToExcel(contacts: Contact[], filename: string = 'contacts') {
  // Créer un nouveau workbook et worksheet
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Contacts', {
    views: [{ state: 'frozen', ySplit: 1 }] // Figer la première ligne
  });

  // Définir les colonnes avec leurs en-têtes
  worksheet.columns = [
    { header: 'Nom', key: 'name', width: 22 },
    { header: 'Société', key: 'company', width: 20 },
    { header: 'Catégorie', key: 'category', width: 16 },
    { header: 'Téléphone', key: 'phone', width: 22 },
    { header: 'Email', key: 'email', width: 40 },
    { header: 'Fonction', key: 'fonction', width: 25 },
    { header: 'Ville', key: 'ville', width: 16 },
    { header: 'ICE', key: 'ice', width: 20 },
    { header: 'Situation (MAD)', key: 'situation', width: 18 },
    { header: 'Date de création', key: 'created_at', width: 16 }
  ];

  // Style de l'en-tête (première ligne)
  const headerRow = worksheet.getRow(1);
  headerRow.height = 35;
  headerRow.font = {
    name: 'Segoe UI',
    size: 12,
    bold: true,
    color: { argb: 'FFFFFFFF' }
  };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF4F46E5' } // Indigo moderne
  };
  headerRow.alignment = {
    vertical: 'middle',
    horizontal: 'center'
  };
  headerRow.border = {
    top: { style: 'thin', color: { argb: 'FF000000' } },
    bottom: { style: 'medium', color: { argb: 'FF000000' } },
    left: { style: 'thin', color: { argb: 'FF000000' } },
    right: { style: 'thin', color: { argb: 'FF000000' } }
  };

  // Ajouter les données
  contacts.forEach((contact, index) => {
    const row = worksheet.addRow({
      name: contact.name || '',
      company: contact.company || '',
      category: contact.category || '',
      phone: contact.phone || '',
      email: contact.email || '',
      fonction: contact.fonction || '',
      ville: contact.ville || '',
      ice: contact.ice || '',
      situation: contact.situation || '',
      created_at: contact.created_at || ''
    });

    // Style des lignes de données
    row.height = 28;
    row.font = {
      name: 'Segoe UI',
      size: 11
    };
    row.alignment = {
      vertical: 'middle',
      horizontal: 'center'
    };

    // Alterner les couleurs de fond (lignes paires en gris clair)
    if (index % 2 === 0) {
      row.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF9FAFB' }
      };
    }

    // Bordures légères pour chaque cellule
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        right: { style: 'thin', color: { argb: 'FFE5E7EB' } }
      };
    });

    // Appliquer la couleur à la colonne Situation selon le montant
    const situationCell = row.getCell('situation');
    if (situationCell) {
      const value = contact.situation || '';
      if (value.startsWith('-')) {
        situationCell.font = { ...row.font, color: { argb: 'FFDC2626' } }; // Rouge
      } else if (value && value !== '0,00') {
        situationCell.font = { ...row.font, color: { argb: 'FF059669' } }; // Vert
      }
    }
  });

  // Générer le fichier avec la date
  const date = new Date().toISOString().split('T')[0];
  const finalFilename = `${filename}_${date}.xlsx`;

  // Écrire dans un buffer puis télécharger
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });

  // Créer un lien de téléchargement et le déclencher
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = finalFilename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(url);
}
