export const PRODUCT_TEXT_LIMITS = {
  name: 80,
  model: 60,
  warranty: 80,
  description: 1200,
} as const;

export const PRODUCT_IMAGE_LIMITS = {
  bytes: 5 * 1024 * 1024,
  minimumWidth: 500,
  minimumHeight: 500,
  recommendedWidth: 1000,
  recommendedHeight: 1000,
} as const;

export const PRODUCT_IMAGE_FORMAT_HINT = "JPG, PNG ou WebP · até 5 MB";
export const PRODUCT_IMAGE_DIMENSION_HINT = "Mín. 500 × 500 px · ideal 1.000 × 1.000 px, quadrada";

type ProductText = { name: string; warranty: string; description: string };
export function productTextErrors(fields: ProductText): Partial<Record<keyof ProductText, string>> {
  const errors: Partial<Record<keyof ProductText, string>> = {};
  const name = fields.name.trim();
  const model = name.split(" · ")[0].trim();
  if (!name) errors.name = "Informe o nome e a capacidade do produto.";
  else if (name.length > PRODUCT_TEXT_LIMITS.name) errors.name = `Use até ${PRODUCT_TEXT_LIMITS.name} caracteres no nome e capacidade.`;
  else if (model.length > PRODUCT_TEXT_LIMITS.model) errors.name = `Use até ${PRODUCT_TEXT_LIMITS.model} caracteres no modelo, antes de ·.`;
  if (fields.warranty.trim().length > PRODUCT_TEXT_LIMITS.warranty) errors.warranty = `Use até ${PRODUCT_TEXT_LIMITS.warranty} caracteres na garantia.`;
  if (fields.description.length > PRODUCT_TEXT_LIMITS.description) errors.description = `Use até ${PRODUCT_TEXT_LIMITS.description} caracteres na descrição.`;
  return errors;
}

export function productImageFileError(file: { size: number; type: string }): string | null {
  if (!Number.isFinite(file.size) || file.size <= 0) return "O arquivo está vazio. Escolha outra imagem.";
  if (file.size > PRODUCT_IMAGE_LIMITS.bytes || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) return "Use JPG, PNG ou WebP de até 5 MB.";
  return null;
}

export function productImageDimensionError(width: number, height: number): string | null {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) return "Não foi possível ler a imagem. Escolha um JPG, PNG ou WebP válido.";
  if (width < PRODUCT_IMAGE_LIMITS.minimumWidth || height < PRODUCT_IMAGE_LIMITS.minimumHeight) return `A imagem tem ${width} × ${height} px. Use pelo menos 500 × 500 px; recomendamos 1.000 × 1.000 px, em formato quadrado.`;
  return null;
}

// Decode only newly selected files. Existing catalog images are never resized,
// cropped or rejected when opening an existing product.
export async function validateProductImage(file: File): Promise<{ width: number; height: number }> {
  const fileError = productImageFileError(file);
  if (fileError) throw new Error(fileError);
  const url = URL.createObjectURL(file);
  try {
    const dimensions = await new Promise<{ width: number; height: number }>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
      image.onerror = () => reject(new Error("Não foi possível abrir a imagem. Escolha um JPG, PNG ou WebP válido."));
      image.src = url;
    });
    const dimensionError = productImageDimensionError(dimensions.width, dimensions.height);
    if (dimensionError) throw new Error(dimensionError);
    return dimensions;
  } finally {
    URL.revokeObjectURL(url);
  }
}
