Add-Type -AssemblyName System.Drawing

$srcPath = "C:\SIH\JanAarogya\assets\branding\jan-aarogya-logo-master.png"
$srcBmp = [System.Drawing.Bitmap]::FromFile($srcPath)

$w = $srcBmp.Width
$h = $srcBmp.Height
Write-Output "Loaded master image: ${w}x${h}"

# Cream background reference color
$creamR = 250.0
$creamG = 242.0
$creamB = 227.0

# Terracotta primary color
$terraR = 158.0
$terraG = 51.0
$terraB = 28.0

# 1. Create Adaptive Background (solid #FAF2E3 cream)
$bgBmp = New-Object System.Drawing.Bitmap(1024, 1024, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$bgGfx = [System.Drawing.Graphics]::FromImage($bgBmp)
$creamBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 250, 242, 227))
$bgGfx.FillRectangle($creamBrush, 0, 0, 1024, 1024)
$bgGfx.Dispose()
$creamBrush.Dispose()
$bgBmp.Save("C:\SIH\JanAarogya\assets\branding\android\adaptive-background.png", [System.Drawing.Imaging.ImageFormat]::Png)
$bgBmp.Dispose()
Write-Output "Saved adaptive-background.png"

# 2. Extract Terracotta Symbol onto transparent canvas (same resolution 1024x1024 first)
$symbolBmp = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)

# Using LockBits for maximum speed and fidelity
$rect = New-Object System.Drawing.Rectangle(0, 0, $w, $h)
$srcData = $srcBmp.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$dstData = $symbolBmp.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::WriteOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)

$bytesCount = [Math]::Abs($srcData.Stride) * $h
$srcBytes = New-Object byte[] $bytesCount
$dstBytes = New-Object byte[] $bytesCount

[System.Runtime.InteropServices.Marshal]::Copy($srcData.Scan0, $srcBytes, 0, $bytesCount)

# Process pixels: 32bppArgb is BGRA (B, G, R, A)
for ($i = 0; $i -lt $bytesCount; $i += 4) {
    $b = [double]$srcBytes[$i]
    $g = [double]$srcBytes[$i + 1]
    $r = [double]$srcBytes[$i + 2]
    $a = [double]$srcBytes[$i + 3]

    if ($a -lt 10) {
        # Transparent
        $dstBytes[$i] = 0
        $dstBytes[$i + 1] = 0
        $dstBytes[$i + 2] = 0
        $dstBytes[$i + 3] = 0
    } else {
        # Calculate saturation/distance from cream
        # In cream: G and B are very high (~242, ~227), in terracotta G and B are low (~51, ~28)
        # Difference in G is high: creamG - terraG = 191
        $diffFromCream = (($creamG - $g) + ($creamB - $b)) / 2.0
        # When pixel is cream, diffFromCream is near 0.
        # When pixel is terracotta, diffFromCream is near 190.
        
        $terraFactor = ($diffFromCream - 15.0) / 140.0
        if ($terraFactor -lt 0) { $terraFactor = 0 }
        if ($terraFactor -gt 1) { $terraFactor = 1 }

        if ($terraFactor -eq 0) {
            # Completely cream background -> transparent in foreground
            $dstBytes[$i] = 0
            $dstBytes[$i + 1] = 0
            $dstBytes[$i + 2] = 0
            $dstBytes[$i + 3] = 0
        } else {
            # Terracotta pixel or anti-aliased edge
            $alpha = [byte]([Math]::Round($terraFactor * ($a / 255.0) * 255.0))
            $dstBytes[$i] = $srcBytes[$i]         # B
            $dstBytes[$i + 1] = $srcBytes[$i + 1] # G
            $dstBytes[$i + 2] = $srcBytes[$i + 2] # R
            $dstBytes[$i + 3] = $alpha            # A
        }
    }
}

[System.Runtime.InteropServices.Marshal]::Copy($dstBytes, 0, $dstData.Scan0, $bytesCount)
$srcBmp.UnlockBits($srcData)
$symbolBmp.UnlockBits($dstData)
$srcBmp.Dispose()

# Measure bounding box of the extracted symbol
$minX = $w; $maxX = 0; $minY = $h; $maxY = 0
for ($y = 0; $y -lt $h; $y += 2) {
    for ($x = 0; $x -lt $w; $x += 2) {
        $pixel = $symbolBmp.GetPixel($x, $y)
        if ($pixel.A -gt 20) {
            if ($x -lt $minX) { $minX = $x }
            if ($x -gt $maxX) { $maxX = $x }
            if ($y -lt $minY) { $minY = $y }
            if ($y -gt $maxY) { $maxY = $y }
        }
    }
}

$symW = $maxX - $minX
$symH = $maxY - $minY
Write-Output "Extracted Symbol Bounding Box: X=[$minX, $maxX] (W=$symW), Y=[$minY, $maxY] (H=$symH)"

# 3. Create Android Adaptive Foreground (1024x1024)
# Follow Android Adaptive Icon Composition Guidance:
# Canvas: 108dp x 108dp (1024x1024 px)
# Outer 18dp is padding (171px on each side)
# Safe zone: 66dp diameter circle (625px)
# Target visual symbol size: 540px (~57dp, ~52.7% of canvas), centered at (512, 512).
# This provides generous margin from the 66dp safe zone (625px) and 72dp launcher mask (682px).
$targetSize = 540.0
$scale = $targetSize / [Math]::Max($symW, $symH)
$destW = [int]($symW * $scale)
$destH = [int]($symH * $scale)
$destX = [int](512 - ($destW / 2))
$destY = [int](512 - ($destH / 2))

$adaptiveFgBmp = New-Object System.Drawing.Bitmap(1024, 1024, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$afgGfx = [System.Drawing.Graphics]::FromImage($adaptiveFgBmp)
$afgGfx.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$afgGfx.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$afgGfx.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

$srcRect = New-Object System.Drawing.Rectangle($minX, $minY, $symW, $symH)
$destRect = New-Object System.Drawing.Rectangle($destX, $destY, $destW, $destH)
$afgGfx.DrawImage($symbolBmp, $destRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
$afgGfx.Dispose()

$adaptiveFgBmp.Save("C:\SIH\JanAarogya\assets\branding\android\adaptive-foreground.png", [System.Drawing.Imaging.ImageFormat]::Png)
Write-Output "Saved adaptive-foreground.png (Symbol placed at [$destX, $destY] with size ${destW}x${destH})"

# 4. Create Android 13+ Monochrome Themed Icon
# Monochrome icon: White (#FFFFFF) silhouette where alpha matches the adaptive foreground
$monoBmp = New-Object System.Drawing.Bitmap(1024, 1024, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$afgData = $adaptiveFgBmp.LockBits((New-Object System.Drawing.Rectangle(0, 0, 1024, 1024)), [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$monoData = $monoBmp.LockBits((New-Object System.Drawing.Rectangle(0, 0, 1024, 1024)), [System.Drawing.Imaging.ImageLockMode]::WriteOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)

$afgBytes = New-Object byte[] $bytesCount
$monoBytes = New-Object byte[] $bytesCount

[System.Runtime.InteropServices.Marshal]::Copy($afgData.Scan0, $afgBytes, 0, $bytesCount)

for ($i = 0; $i -lt $bytesCount; $i += 4) {
    $a = $afgBytes[$i + 3]
    $monoBytes[$i] = 255     # B
    $monoBytes[$i + 1] = 255 # G
    $monoBytes[$i + 2] = 255 # R
    $monoBytes[$i + 3] = $a  # A
}

[System.Runtime.InteropServices.Marshal]::Copy($monoBytes, 0, $monoData.Scan0, $bytesCount)
$adaptiveFgBmp.UnlockBits($afgData)
$monoBmp.UnlockBits($monoData)
$adaptiveFgBmp.Dispose()

$monoBmp.Save("C:\SIH\JanAarogya\assets\branding\android\adaptive-monochrome.png", [System.Drawing.Imaging.ImageFormat]::Png)
$monoBmp.Dispose()
Write-Output "Saved adaptive-monochrome.png"

# 5. Create Standard / iOS App Icon (jan-aarogya-icon.png):
# 1024x1024 with solid #FAF2E3 background and centered terracotta symbol within iOS safe zone (~680px)
$iconBmp = New-Object System.Drawing.Bitmap(1024, 1024, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$iconGfx = [System.Drawing.Graphics]::FromImage($iconBmp)
$iconGfx.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$iconGfx.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$iconGfx.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

$iconBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 250, 242, 227))
$iconGfx.FillRectangle($iconBrush, 0, 0, 1024, 1024)
$iconBrush.Dispose()

# Center symbol with ~660px size for standard icon
$iconScale = 660.0 / [Math]::Max($symW, $symH)
$iDestW = [int]($symW * $iconScale)
$iDestH = [int]($symH * $iconScale)
$iDestX = [int](512 - ($iDestW / 2))
$iDestY = [int](512 - ($iDestH / 2))
$iconGfx.DrawImage($symbolBmp, (New-Object System.Drawing.Rectangle($iDestX, $iDestY, $iDestW, $iDestH)), $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
$iconGfx.Dispose()

$iconBmp.Save("C:\SIH\JanAarogya\assets\branding\jan-aarogya-icon.png", [System.Drawing.Imaging.ImageFormat]::Png)
$iconBmp.Dispose()
Write-Output "Saved jan-aarogya-icon.png"

# 6. Splash Icon (splash-icon.png)
# Clean centered logo on transparent canvas (280x280 or 512x512) for expo-splash-screen
$splashBmp = New-Object System.Drawing.Bitmap(512, 512, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$splashGfx = [System.Drawing.Graphics]::FromImage($splashBmp)
$splashGfx.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$splashGfx.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$splashGfx.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

$spScale = 400.0 / [Math]::Max($symW, $symH)
$spDestW = [int]($symW * $spScale)
$spDestH = [int]($symH * $spScale)
$spDestX = [int](256 - ($spDestW / 2))
$spDestY = [int](256 - ($spDestH / 2))
$splashGfx.DrawImage($symbolBmp, (New-Object System.Drawing.Rectangle($spDestX, $spDestY, $spDestW, $spDestH)), $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
$splashGfx.Dispose()

$splashBmp.Save("C:\SIH\JanAarogya\assets\branding\splash-icon.png", [System.Drawing.Imaging.ImageFormat]::Png)
$splashBmp.Dispose()
Write-Output "Saved splash-icon.png"

# 7. Favicon (192x192)
$favBmp = New-Object System.Drawing.Bitmap(192, 192, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$favGfx = [System.Drawing.Graphics]::FromImage($favBmp)
$favGfx.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$favGfx.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$favGfx.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

$favScale = 160.0 / [Math]::Max($symW, $symH)
$favDestW = [int]($symW * $favScale)
$favDestH = [int]($symH * $favScale)
$favDestX = [int](96 - ($favDestW / 2))
$favDestY = [int](96 - ($favDestH / 2))
$favGfx.DrawImage($symbolBmp, (New-Object System.Drawing.Rectangle($favDestX, $favDestY, $favDestW, $favDestH)), $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
$favGfx.Dispose()

$favBmp.Save("C:\SIH\JanAarogya\assets\branding\favicon.png", [System.Drawing.Imaging.ImageFormat]::Png)
$favBmp.Dispose()
Write-Output "Saved favicon.png"

$symbolBmp.Dispose()
Write-Output "All branding assets generated successfully!"
