import ExcelJS from 'exceljs'
import type { SaleWithLines } from '@/shared/pos/types'

interface Contact {
  name: string
  company?: string
  category: string
  phone?: string
  email?: string
  adresse?: string
  fonction?: string
  ice?: string
  ville?: string
  situation?: string
  created_at?: string
}

export async function exportContactsToExcel(contacts: Contact[], filename: string = 'contacts') {
  const workbook = new ExcelJS.Workbook()
  const worksheet = workbook.addWorksheet('Contacts', {
    views: [{ state: 'frozen', ySplit: 1 }],
  })

  worksheet.columns = [
    { header: 'Nom', key: 'name', width: 22 },
    { header: 'Société', key: 'company', width: 20 },
    { header: 'Catégorie', key: 'category', width: 16 },
    { header: 'Téléphone', key: 'phone', width: 22 },
    { header: 'Email', key: 'email', width: 40 },
    { header: 'Adresse', key: 'adresse', width: 32 },
    { header: 'Fonction', key: 'fonction', width: 25 },
    { header: 'Ville', key: 'ville', width: 16 },
    { header: 'ICE', key: 'ice', width: 20 },
    { header: 'Situation (MAD)', key: 'situation', width: 18 },
    { header: 'Date de création', key: 'created_at', width: 16 },
  ]

  const headerRow = worksheet.getRow(1)
  headerRow.height = 35
  headerRow.font = {
    name: 'Segoe UI',
    size: 12,
    bold: true,
    color: { argb: 'FFFFFFFF' },
  }
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF4F46E5' },
  }
  headerRow.alignment = { vertical: 'middle', horizontal: 'center' }
  headerRow.border = {
    top: { style: 'thin', color: { argb: 'FF000000' } },
    bottom: { style: 'medium', color: { argb: 'FF000000' } },
    left: { style: 'thin', color: { argb: 'FF000000' } },
    right: { style: 'thin', color: { argb: 'FF000000' } },
  }

  contacts.forEach((contact, index) => {
    const row = worksheet.addRow({
      name: contact.name || '',
      company: contact.company || '',
      category: contact.category || '',
      phone: contact.phone || '',
      email: contact.email || '',
      adresse: contact.adresse || '',
      fonction: contact.fonction || '',
      ville: contact.ville || '',
      ice: contact.ice || '',
      situation: contact.situation || '',
      created_at: contact.created_at || '',
    })

    row.height = 28
    row.font = { name: 'Segoe UI', size: 11 }
    row.alignment = { vertical: 'middle', horizontal: 'center' }

    if (index % 2 === 0) {
      row.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF9FAFB' },
      }
    }

    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        right: { style: 'thin', color: { argb: 'FFE5E7EB' } },
      }
    })

    const situationCell = row.getCell('situation')
    if (situationCell) {
      const value = contact.situation || ''
      if (value.startsWith('-')) {
        situationCell.font = { ...row.font, color: { argb: 'FFDC2626' } }
      } else if (value && value !== '0,00') {
        situationCell.font = { ...row.font, color: { argb: 'FF059669' } }
      }
    }
  })

  const date = new Date().toISOString().split('T')[0]
  const finalFilename = `${filename}_${date}.xlsx`

  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })

  const url = window.URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = finalFilename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.URL.revokeObjectURL(url)
}

type ShopifyReportOptions = {
  sales: SaleWithLines[]
  depotLabel: string
  since?: string | null
}

const headerStyle = {
  font: { name: 'Segoe UI', size: 12, bold: true, color: { argb: 'FFFFFFFF' } },
  fill: {
    type: 'pattern' as const,
    pattern: 'solid' as const,
    fgColor: { argb: 'FF0EA5E9' },
  },
  alignment: { vertical: 'middle' as const, horizontal: 'center' as const },
}

export async function exportShopifySalesReport({ sales, depotLabel, since }: ShopifyReportOptions) {
  const workbook = new ExcelJS.Workbook()
  const worksheet = workbook.addWorksheet('Ventes Shopify', {
    views: [{ state: 'frozen', ySplit: 3 }],
  })

  const periodLabel = since
    ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(since),
      )
    : 'Toutes périodes'

  const titleRow = worksheet.addRow([`Ventes Shopify – ${depotLabel}`, `Depuis ${periodLabel}`])
  titleRow.font = { name: 'Segoe UI', size: 14, bold: true, color: { argb: 'FF0F172A' } }
  titleRow.alignment = { vertical: 'middle', horizontal: 'left' }
  worksheet.mergeCells(1, 1, 1, 3)

  worksheet.addRow([])

  worksheet.columns = [
    { header: 'Date', key: 'date', width: 18 },
    { header: 'Heure', key: 'time', width: 12 },
    { header: 'Commande', key: 'order', width: 16 },
    { header: 'Client', key: 'customer', width: 24 },
    { header: 'Produits (DH)', key: 'products', width: 16, style: { numFmt: '#,##0.00' } },
    { header: 'Livraison (DH)', key: 'shipping', width: 16, style: { numFmt: '#,##0.00' } },
    { header: 'Total (DH)', key: 'total', width: 16, style: { numFmt: '#,##0.00' } },
    { header: 'Mode de paiement', key: 'payment', width: 16 },
    { header: 'Notes', key: 'notes', width: 40 },
  ]

  const header = worksheet.getRow(3)
  header.height = 28
  header.font = headerStyle.font
  header.alignment = headerStyle.alignment
  header.fill = headerStyle.fill

  const sums = {
    products: 0,
    shipping: 0,
    total: 0,
  }

  sales.forEach((sale) => {
    const saleDate = new Date(sale.sale_date || sale.created_at)
    const productTotal = sale.lines.reduce((acc, line) => acc + (line.total_price ?? 0), 0)
    const shipping = sale.shipping_fee ?? 0
    const total = sale.total_amount ?? productTotal + shipping

    worksheet.addRow({
      date: new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' }).format(saleDate),
      time: new Intl.DateTimeFormat('fr-FR', { timeStyle: 'short' }).format(saleDate),
      order: sale.sale_number || sale.id,
      customer: sale.contact?.full_name || sale.contact?.company || '—',
      products: productTotal,
      shipping,
      total,
      payment: sale.payment_method || '—',
      notes: sale.notes || '',
    })

    sums.products += productTotal
    sums.shipping += shipping
    sums.total += total
  })

  const summaryRow = worksheet.addRow({
    date: 'Totaux',
    products: sums.products,
    shipping: sums.shipping,
    total: sums.total,
  })
  summaryRow.font = { name: 'Segoe UI', bold: true }
  summaryRow.eachCell((cell, colNumber) => {
    if (colNumber >= 5 && colNumber <= 7) {
      cell.border = {
        top: { style: 'double', color: { argb: 'FF0EA5E9' } },
        bottom: { style: 'thin', color: { argb: 'FF0EA5E9' } },
      }
    }
  })

  worksheet.getColumn('products').alignment = { horizontal: 'right' }
  worksheet.getColumn('shipping').alignment = { horizontal: 'right' }
  worksheet.getColumn('total').alignment = { horizontal: 'right' }

  const filename = `rapport_shopify_${depotLabel.replace(/\s+/g, '_').toLowerCase()}_${new Date()
    .toISOString()
    .split('T')[0]}.xlsx`
  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = window.URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.URL.revokeObjectURL(url)
}
