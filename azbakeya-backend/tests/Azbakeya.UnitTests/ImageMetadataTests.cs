using System.Text;
using Azbakeya.Infrastructure.Storage;
using Xunit;

namespace Azbakeya.UnitTests;

/// <summary>
/// The metadata a phone writes into a photo must not reach the site. These build the smallest
/// containers that carry it, so the assertion is about the segment and not about a real picture.
/// </summary>
public class ImageMetadataTests
{
    private static byte[] JpegWithExif()
    {
        var bytes = new List<byte> { 0xFF, 0xD8 };            // SOI
        bytes.AddRange(new byte[] { 0xFF, 0xE0, 0x00, 0x04, 0x00, 0x00 }); // APP0, empty
        bytes.AddRange(new byte[] { 0xFF, 0xE1, 0x00, 0x06 }); // APP1 Exif, 4 bytes of payload
        bytes.AddRange(Encoding.ASCII.GetBytes("GPS!"));
        bytes.AddRange(new byte[] { 0xFF, 0xFE, 0x00, 0x04 }); // COM, 2 bytes of payload
        bytes.AddRange(Encoding.ASCII.GetBytes("hi"));
        bytes.AddRange(new byte[] { 0xFF, 0xDA, 0x00, 0x02, 0x11, 0x22 }); // SOS + scan data
        bytes.AddRange(new byte[] { 0xFF, 0xD9 });            // EOI
        return bytes.ToArray();
    }

    [Fact]
    public void Jpeg_Loses_Its_Exif_And_Comment_And_Keeps_Its_Image()
    {
        var original = JpegWithExif();
        var cleaned = ImageMetadata.Strip(original, "image/jpeg");

        Assert.Equal(0xFF, cleaned[0]);
        Assert.Equal(0xD8, cleaned[1]);
        // APP0 survives, APP1 and COM do not, and the scan data after SOS is untouched.
        var text = Encoding.ASCII.GetString(cleaned);
        Assert.Equal(0xE0, cleaned[3]);               // APP0 is still the first segment
        Assert.DoesNotContain("GPS!", text);
        Assert.DoesNotContain("hi", text);
        var tail = new byte[] { 0xFF, 0xDA, 0x00, 0x02, 0x11, 0x22, 0xFF, 0xD9 };
        Assert.True(cleaned.AsSpan(cleaned.Length - tail.Length).SequenceEqual(tail));
        Assert.True(cleaned.Length < original.Length);
    }

    [Fact]
    public void Png_Loses_Its_Text_And_Exif_Chunks()
    {
        static byte[] Chunk(string type, byte[] data)
        {
            var chunk = new List<byte>();
            var length = new byte[4];
            System.Buffers.Binary.BinaryPrimitives.WriteUInt32BigEndian(length, (uint)data.Length);
            chunk.AddRange(length);
            chunk.AddRange(Encoding.ASCII.GetBytes(type));
            chunk.AddRange(data);
            chunk.AddRange(new byte[4]); // CRC, not checked by the stripper
            return chunk.ToArray();
        }

        var png = new List<byte> { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A };
        png.AddRange(Chunk("IHDR", new byte[13]));
        png.AddRange(Chunk("tEXt", Encoding.ASCII.GetBytes("Author\0someone")));
        png.AddRange(Chunk("eXIf", new byte[8]));
        png.AddRange(Chunk("IDAT", new byte[4]));
        png.AddRange(Chunk("IEND", Array.Empty<byte>()));

        var cleaned = ImageMetadata.Strip(png.ToArray(), "image/png");
        var text = Encoding.ASCII.GetString(cleaned);

        Assert.Contains("IHDR", text);
        Assert.Contains("IDAT", text);
        Assert.Contains("IEND", text);
        Assert.DoesNotContain("tEXt", text);
        Assert.DoesNotContain("eXIf", text);
        Assert.DoesNotContain("someone", text);
    }

    [Fact]
    public void Webp_Loses_Its_Exif_Chunk_And_Keeps_Its_Length_Honest()
    {
        static byte[] Chunk(string fourcc, byte[] data)
        {
            var chunk = new List<byte>();
            chunk.AddRange(Encoding.ASCII.GetBytes(fourcc));
            var size = new byte[4];
            System.Buffers.Binary.BinaryPrimitives.WriteUInt32LittleEndian(size, (uint)data.Length);
            chunk.AddRange(size);
            chunk.AddRange(data);
            if (data.Length % 2 == 1) chunk.Add(0);
            return chunk.ToArray();
        }

        var body = new List<byte>();
        body.AddRange(Chunk("VP8 ", new byte[4]));
        body.AddRange(Chunk("EXIF", new byte[6]));
        var webp = new List<byte>();
        webp.AddRange(Encoding.ASCII.GetBytes("RIFF"));
        var riff = new byte[4];
        System.Buffers.Binary.BinaryPrimitives.WriteUInt32LittleEndian(riff, (uint)(4 + body.Count));
        webp.AddRange(riff);
        webp.AddRange(Encoding.ASCII.GetBytes("WEBP"));
        webp.AddRange(body);

        var cleaned = ImageMetadata.Strip(webp.ToArray(), "image/webp");
        var text = Encoding.ASCII.GetString(cleaned);

        Assert.Contains("VP8 ", text);
        Assert.DoesNotContain("EXIF", text);
        var declared = System.Buffers.Binary.BinaryPrimitives.ReadUInt32LittleEndian(cleaned.AsSpan(4, 4));
        Assert.Equal((uint)(cleaned.Length - 8), declared);
    }

    [Fact]
    public void An_Image_It_Does_Not_Recognise_Comes_Back_Untouched()
    {
        var bytes = Encoding.ASCII.GetBytes("GIF89a not something this strips");
        Assert.Equal(bytes, ImageMetadata.Strip(bytes, "image/gif"));
    }
}
