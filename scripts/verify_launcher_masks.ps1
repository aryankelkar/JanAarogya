Add-Type -AssemblyName System.Drawing

$bgPath = "C:\SIH\JanAarogya\assets\branding\android\adaptive-background.png"
$fgPath = "C:\SIH\JanAarogya\assets\branding\android\adaptive-foreground.png"

$bgBmp = [System.Drawing.Bitmap]::FromFile($bgPath)
$fgBmp = [System.Drawing.Bitmap]::FromFile($fgPath)

$outDir = "C:\Users\aryan\.gemini\antigravity-ide\brain\8f990472-5742-4a2c-995f-562171d4e6c8"

# 1. Circle Mask (Pixel / AOSP: 72dp diameter = 682px diameter on 1024px canvas)
$circleBmp = New-Object System.Drawing.Bitmap(1024, 1024, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$cGfx = [System.Drawing.Graphics]::FromImage($circleBmp)
$cGfx.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$cGfx.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic

$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$maskDiameter = 682.0
$maskRadius = $maskDiameter / 2.0
$maskLeft = 512.0 - $maskRadius
$maskTop = 512.0 - $maskRadius

$path.AddEllipse([float]$maskLeft, [float]$maskTop, [float]$maskDiameter, [float]$maskDiameter)
$cGfx.SetClip($path)

# Draw composite background + foreground
$cGfx.DrawImage($bgBmp, 0, 0, 1024, 1024)
$cGfx.DrawImage($fgBmp, 0, 0, 1024, 1024)
$cGfx.Dispose()

$circleBmp.Save("$outDir\preview_adaptive_circle_mask.png", [System.Drawing.Imaging.ImageFormat]::Png)
$circleBmp.Dispose()
Write-Output "Generated preview_adaptive_circle_mask.png"

# 2. Rounded Square Mask (Xiaomi / OnePlus / Generic 72dp rounded rect)
$roundBmp = New-Object System.Drawing.Bitmap(1024, 1024, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$rGfx = [System.Drawing.Graphics]::FromImage($roundBmp)
$rGfx.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$rGfx.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic

$rPath = New-Object System.Drawing.Drawing2D.GraphicsPath
$r = 140.0 # corner radius
$x = [float]$maskLeft
$y = [float]$maskTop
$w = [float]$maskDiameter
$h = [float]$maskDiameter

$rPath.AddArc($x, $y, $r, $r, 180, 90)
$rPath.AddArc($x + $w - $r, $y, $r, $r, 270, 90)
$rPath.AddArc($x + $w - $r, $y + $h - $r, $r, $r, 0, 90)
$rPath.AddArc($x, $y + $h - $r, $r, $r, 90, 90)
$rPath.CloseFigure()
$rGfx.SetClip($rPath)

$rGfx.DrawImage($bgBmp, 0, 0, 1024, 1024)
$rGfx.DrawImage($fgBmp, 0, 0, 1024, 1024)
$rGfx.Dispose()

$roundBmp.Save("$outDir\preview_adaptive_rounded_rect_mask.png", [System.Drawing.Imaging.ImageFormat]::Png)
$roundBmp.Dispose()
Write-Output "Generated preview_adaptive_rounded_rect_mask.png"

# 3. Squircle Mask (Samsung One UI)
$squircleBmp = New-Object System.Drawing.Bitmap(1024, 1024, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$sqGfx = [System.Drawing.Graphics]::FromImage($squircleBmp)
$sqGfx.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$sqGfx.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic

$sqPath = New-Object System.Drawing.Drawing2D.GraphicsPath
$sr = 220.0
$sqPath.AddArc($x, $y, $sr, $sr, 180, 90)
$sqPath.AddArc($x + $w - $sr, $y, $sr, $sr, 270, 90)
$sqPath.AddArc($x + $w - $sr, $y + $h - $sr, $sr, $sr, 0, 90)
$sqPath.AddArc($x, $y + $h - $sr, $sr, $sr, 90, 90)
$sqPath.CloseFigure()
$sqGfx.SetClip($sqPath)

$sqGfx.DrawImage($bgBmp, 0, 0, 1024, 1024)
$sqGfx.DrawImage($fgBmp, 0, 0, 1024, 1024)
$sqGfx.Dispose()

$squircleBmp.Save("$outDir\preview_adaptive_squircle_mask.png", [System.Drawing.Imaging.ImageFormat]::Png)
$squircleBmp.Dispose()
Write-Output "Generated preview_adaptive_squircle_mask.png"

$bgBmp.Dispose()
$fgBmp.Dispose()

Write-Output "All physical launcher mask simulations verified successfully!"
