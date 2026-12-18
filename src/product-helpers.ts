import { parseSdkVersion } from "./api";
import { ProductInfo } from "./optimizer-types";

export function getProductFullMask(productInfo: ProductInfo) {
  // we use two bits per product, so each product can have a release and debug
  // variant
  return (1n << BigInt((productInfo.productMap.bits ?? 0) * 2)) - 1n;
}

export function getOneProductMask(bit: number) {
  return 3n << BigInt(bit * 2);
}

export function getMaskForProduct(
  productInfo: ProductInfo,
  product: string,
  addNew = false
) {
  let pi = productInfo.productMap.get(product);
  if (pi == null) {
    if (!addNew) throw new Error(`Unexpected product: ${product}`);
    const ciqs = productInfo.devices[product]?.ciqVersions
      .map((v) => parseSdkVersion(v))
      .sort()
      .filter((v, i, arr) => v !== 0 && v !== arr[i - 1]);
    if (!ciqs) throw new Error(`Unsupported product: ${product}`);
    if (!ciqs.length) {
      throw new Error(`Missing ciq info for ${product}`);
    }
    pi = {
      id: productInfo.productMap.bits ?? 0,
      ciqs,
    };
    productInfo.productMap.bits = pi.id + ciqs.length;
    productInfo.productMap.set(product, pi);
  }
  const mask = (1n << BigInt(pi.ciqs.length * 2)) - 1n;
  return mask << BigInt(pi.id * 2);
}

export function getProductListForMask(productInfo: ProductInfo, mask: bigint) {
  return Array.from(
    productInfo.productMap.keys().filter((product) => {
      const m = getMaskForProduct(productInfo, product);
      return (m & mask) !== 0n;
    })
  );
}
