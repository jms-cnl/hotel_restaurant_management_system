export const mediaImageOrFallback = <View>(
    url: string | null | undefined,
    renderImage: (url: string) => View,
    fallback: View,
): View => url ? renderImage(url) : fallback;
