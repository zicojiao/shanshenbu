export async function loadImage(url, signal) {
  signal?.throwIfAborted();
  const image = new Image();
  let cancel;
  try {
    await new Promise((resolve, reject) => {
      cancel = () => {
        reject(signal.reason);
        image.removeAttribute('src');
      };
      signal?.addEventListener('abort', cancel, { once: true });
      image.src = url;
      image.decode().then(resolve, reject);
    });
    return image;
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
}
