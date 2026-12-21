using System.Buffers.Binary;

namespace Azbakeya.Infrastructure.Storage;

/// <summary>
/// Removes the metadata a phone camera writes into a photo, before anyone else can read it.
///
/// A photo taken on a phone carries its GPS coordinates, the camera model and the time it was
/// taken. A seller uploading a picture of a book from their living room was publishing the
/// coordinates of their living room, and nothing in the site said so. The image itself is untouched:
/// only the metadata blocks are dropped, so the pixels, the colour profile and the orientation of
/// the picture stay exactly as they were.
///
/// Everything here works on the bytes, because the API has no image library and does not need one
/// to cut out segments: JPEG is a list of marked segments, PNG is a list of chunks and WebP is a
/// RIFF container of chunks. An image it does not recognise comes back unchanged.
/// </summary>
public static class ImageMetadata
{
    public static byte[] Strip(byte[] bytes, string? contentType)
    {
        if (bytes.Length < 12) return bytes;
        return contentType?.ToLowerInvariant() switch
        {
            "image/jpeg" or "image/jpg" => StripJpeg(bytes),
            "image/png" => StripPng(bytes),
            "image/webp" => StripWebp(bytes),
            _ => bytes
        };
    }

    private static bool StartsWith(byte[] bytes, params byte[] prefix) =>
        bytes.Length >= prefix.Length && bytes.AsSpan(0, prefix.Length).SequenceEqual(prefix);

    /// <summary>
    /// JPEG: drop APP1 (Exif and XMP), APP13 (Photoshop/IPTC) and COM, keep everything else,
    /// including APP0 (JFIF), APP2 (the colour profile) and APP14 (Adobe). Reading stops at the
    /// first scan, because the compressed image follows it.
    /// </summary>
    private static byte[] StripJpeg(byte[] bytes)
    {
        if (!StartsWith(bytes, 0xFF, 0xD8)) return bytes;

        var output = new List<byte>(bytes.Length);
        output.Add(0xFF);
        output.Add(0xD8);

        var at = 2;
        while (at + 4 <= bytes.Length)
        {
            if (bytes[at] != 0xFF)
            {
                // Not a segment boundary any more: the rest is image data, kept as it is.
                output.AddRange(bytes.AsSpan(at));
                return output.ToArray();
            }

            var marker = bytes[at + 1];
            if (marker == 0xD8 || (marker >= 0xD0 && marker <= 0xD9))
            {
                output.Add(0xFF);
                output.Add(marker);
                at += 2;
                continue;
            }

            // Start of scan or end of image: copy the remainder untouched.
            if (marker == 0xDA || marker == 0xD9)
            {
                output.AddRange(bytes.AsSpan(at));
                return output.ToArray();
            }

            var length = BinaryPrimitives.ReadUInt16BigEndian(bytes.AsSpan(at + 2, 2));
            if (length < 2 || at + 2 + length > bytes.Length)
            {
                output.AddRange(bytes.AsSpan(at));
                return output.ToArray();
            }

            var drop = marker == 0xE1 || marker == 0xED || marker == 0xFE;
            if (!drop) output.AddRange(bytes.AsSpan(at, 2 + length));
            at += 2 + length;
        }

        return output.ToArray();
    }

    /// <summary>
    /// PNG: drop eXIf, tEXt, zTXt, iTXt and tIME. The image data chunks and the colour chunks stay.
    /// </summary>
    private static byte[] StripPng(byte[] bytes)
    {
        if (!StartsWith(bytes, 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)) return bytes;

        var output = new List<byte>(bytes.Length);
        output.AddRange(bytes.AsSpan(0, 8));

        var at = 8;
        while (at + 12 <= bytes.Length)
        {
            var length = BinaryPrimitives.ReadUInt32BigEndian(bytes.AsSpan(at, 4));
            if (length > int.MaxValue || at + 12 + (int)length > bytes.Length) break;

            var type = System.Text.Encoding.ASCII.GetString(bytes, at + 4, 4);
            var total = 12 + (int)length;
            var drop = type is "eXIf" or "tEXt" or "zTXt" or "iTXt" or "tIME";
            if (!drop) output.AddRange(bytes.AsSpan(at, total));
            at += total;

            if (type == "IEND") break;
        }

        if (at < bytes.Length) output.AddRange(bytes.AsSpan(at));
        return output.ToArray();
    }

    /// <summary>
    /// WebP: drop the EXIF and XMP chunks and rewrite the container's own length.
    /// </summary>
    private static byte[] StripWebp(byte[] bytes)
    {
        if (!StartsWith(bytes, (byte)'R', (byte)'I', (byte)'F', (byte)'F')
            || !StartsWith(bytes.AsSpan(8).ToArray(), (byte)'W', (byte)'E', (byte)'B', (byte)'P'))
            return bytes;

        var body = new List<byte>(bytes.Length);
        var at = 12;
        while (at + 8 <= bytes.Length)
        {
            var fourcc = System.Text.Encoding.ASCII.GetString(bytes, at, 4);
            var size = BinaryPrimitives.ReadUInt32LittleEndian(bytes.AsSpan(at + 4, 4));
            var total = 8 + (int)size + ((int)size % 2);
            if (size > int.MaxValue || at + total > bytes.Length) break;

            if (fourcc is not ("EXIF" or "XMP ")) body.AddRange(bytes.AsSpan(at, total));
            at += total;
        }

        var output = new List<byte>(body.Count + 12);
        output.AddRange("RIFF"u8.ToArray());
        var riffSize = new byte[4];
        BinaryPrimitives.WriteUInt32LittleEndian(riffSize, (uint)(4 + body.Count));
        output.AddRange(riffSize);
        output.AddRange("WEBP"u8.ToArray());
        output.AddRange(body);
        return output.ToArray();
    }
}
