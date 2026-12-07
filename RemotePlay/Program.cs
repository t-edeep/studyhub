using Microsoft.EntityFrameworkCore;
using Npgsql;
using RemotePlay.Models.Context;
using RemotePlay.Utils;
using RemotePlay.Models.Configuration;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;
using RemotePlay.Hubs;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;

static List<string> GetLocalLanIpv4Addresses()
{
    var ips = new List<string>();
    try
    {
        foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (ni.OperationalStatus != OperationalStatus.Up ||
                ni.NetworkInterfaceType == NetworkInterfaceType.Loopback ||
                ni.NetworkInterfaceType == NetworkInterfaceType.Tunnel)
            {
                continue;
            }
            var desc = (ni.Description + " " + ni.Name).ToLowerInvariant();
            if (desc.Contains("virtual") || desc.Contains("vmware") || desc.Contains("hyper-v") ||
                desc.Contains("docker") || desc.Contains("npcap") || desc.Contains("loopback"))
            {
                continue;
            }
            foreach (var ua in ni.GetIPProperties().UnicastAddresses)
            {
                if (ua.Address.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(ua.Address))
                {
                    var ipStr = ua.Address.ToString();
                    if (!ipStr.StartsWith("169.254.", StringComparison.Ordinal) && !ips.Contains(ipStr))
                    {
                        ips.Add(ipStr);
                    }
                }
            }
        }
    }
    catch { }
    return ips;
}

static bool IsTrustedWebOrigin(string? origin, string[]? configuredOrigins)
{
    if (string.IsNullOrWhiteSpace(origin))
        return false;

    if (configuredOrigins != null && configuredOrigins.Any(o => string.Equals(o?.TrimEnd('/'), origin.TrimEnd('/'), StringComparison.OrdinalIgnoreCase)))
        return true;

    if (!Uri.TryCreate(origin, UriKind.Absolute, out var uri))
        return false;

    var host = uri.Host.ToLowerInvariant();
    if (host == "localhost" || host == "127.0.0.1" || host.EndsWith(".local", StringComparison.Ordinal))
        return true;

    // Allow GitHub Pages, Cloudflare Tunnel, Vercel, and private LAN IPs
    if (host.EndsWith(".github.io", StringComparison.Ordinal) ||
        host.EndsWith(".trycloudflare.com", StringComparison.Ordinal) ||
        host.EndsWith(".vercel.app", StringComparison.Ordinal))
    {
        return true;
    }

    if (IPAddress.TryParse(host, out var ip) && ip.AddressFamily == AddressFamily.InterNetwork)
    {
        var b = ip.GetAddressBytes();
        if (b[0] == 10 ||
            (b[0] == 172 && b[1] >= 16 && b[1] <= 31) ||
            (b[0] == 192 && b[1] == 168))
        {
            return true;
        }
    }

    return false;
}

static string? ExtractBearerOrHubQueryToken(HttpContext context)
{
    var authHeader = context.Request.Headers.Authorization.FirstOrDefault();
    if (!string.IsNullOrWhiteSpace(authHeader) && authHeader.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
    {
        var headerToken = authHeader["Bearer ".Length..].Trim();
        if (!string.IsNullOrEmpty(headerToken))
            return headerToken;
    }

    if (context.Request.Path.StartsWithSegments("/hubs"))
    {
        var queryToken = context.Request.Query["access_token"].FirstOrDefault();
        if (!string.IsNullOrWhiteSpace(queryToken))
            return queryToken.Trim();
    }

    return null;
}

var builder = WebApplication.CreateBuilder(args);

// Ensure local data directory exists for SQLite / persistent JWT secret
var localDataDir = Path.Combine(builder.Environment.ContentRootPath, "data");
Directory.CreateDirectory(localDataDir);

// Add services to the container.

builder.Services.AddControllers();
// Learn more about configuring OpenAPI at https://aka.ms/aspnet/openapi
builder.Services.AddOpenApi();

// 配置 CORS
var allowedOrigins = builder.Configuration.GetSection("CORS:AllowedOrigins").Get<string[]>();
var allowAllOrigins = builder.Configuration.GetValue<bool>("CORS:AllowAllOrigins", false);

builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowWebClient", policy =>
    {
        if (allowAllOrigins || builder.Environment.IsDevelopment())
        {
            policy.SetIsOriginAllowed(_ => true)
                  .AllowAnyMethod()
                  .AllowAnyHeader()
                  .AllowCredentials();
        }
        else
        {
            policy.SetIsOriginAllowed(origin => IsTrustedWebOrigin(origin, allowedOrigins))
                  .AllowAnyMethod()
                  .AllowAnyHeader()
                  .AllowCredentials();
        }
    });
});

#region Add Authentication & Authorization
// 配置JWT认证（若生产环境未显式配置 JWT:Secret，则自动生成并持久化本地密钥，免除手动配置烦恼）
var jwtSecret = builder.Configuration["JWT:Secret"];
if (string.IsNullOrWhiteSpace(jwtSecret))
{
    var secretFilePath = Path.Combine(localDataDir, "jwt-secret.key");
    if (File.Exists(secretFilePath))
    {
        jwtSecret = File.ReadAllText(secretFilePath).Trim();
    }
    if (string.IsNullOrWhiteSpace(jwtSecret) || jwtSecret.Length < 32)
    {
        jwtSecret = Convert.ToBase64String(RandomNumberGenerator.GetBytes(48));
        File.WriteAllText(secretFilePath, jwtSecret);
    }
}
builder.Configuration["JWT:Secret"] = jwtSecret;
var jwtIssuer = builder.Configuration["JWT:Issuer"] ?? "RemotePlay";
var jwtAudience = builder.Configuration["JWT:Audience"] ?? "RemotePlayClient";

builder.Services.AddAuthentication(options =>
{
    options.DefaultAuthenticateScheme = "MultiBearer";
    options.DefaultChallengeScheme = "MultiBearer";
})
.AddJwtBearer(options =>
{
    options.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuerSigningKey = true,
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtSecret)),
        ValidateIssuer = true,
        ValidIssuer = jwtIssuer,
        ValidateAudience = true,
        ValidAudience = jwtAudience,
        ValidateLifetime = true,
        ClockSkew = TimeSpan.FromMinutes(1)
    };
    
    // SignalR WebSocket连接需要从query string读取token
    options.Events = new JwtBearerEvents
    {
        OnMessageReceived = context =>
        {
            if (context.HttpContext.Request.Path.StartsWithSegments("/hubs"))
            {
                var token = ExtractBearerOrHubQueryToken(context.HttpContext);
                if (!string.IsNullOrEmpty(token))
                {
                    context.Token = token;
                }
            }
            return Task.CompletedTask;
        },
        OnTokenValidated = context =>
        {
            // refresh token 不能当作 access token 访问受保护接口
            var tokenUse = context.Principal?.FindFirst("token_use")?.Value;
            if (string.Equals(tokenUse, "refresh", StringComparison.Ordinal))
            {
                context.Fail("Refresh token cannot be used as access token");
            }
            return Task.CompletedTask;
        }
    };
})
.AddJwtBearer("Supabase", options =>
{
    var supabaseUrl = builder.Configuration["Supabase:Url"]?.TrimEnd('/');
    if (!string.IsNullOrWhiteSpace(supabaseUrl))
    {
        options.Authority = $"{supabaseUrl}/auth/v1";
        options.Audience = "authenticated";
        options.RequireHttpsMetadata = supabaseUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase);
    }
    options.Events = new JwtBearerEvents
    {
        OnMessageReceived = context =>
        {
            if (context.HttpContext.Request.Path.StartsWithSegments("/hubs"))
            {
                var token = ExtractBearerOrHubQueryToken(context.HttpContext);
                if (!string.IsNullOrEmpty(token))
                {
                    context.Token = token;
                }
            }
            return Task.CompletedTask;
        }
    };
})
.AddPolicyScheme("MultiBearer", "MultiBearer", options =>
{
    options.ForwardDefaultSelector = context =>
    {
        var rawToken = ExtractBearerOrHubQueryToken(context);
        if (!string.IsNullOrWhiteSpace(rawToken))
        {
            try
            {
                var jwt = new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler().ReadJwtToken(rawToken);
                if (jwt.Issuer != null && jwt.Issuer.Contains("/auth/v1", StringComparison.OrdinalIgnoreCase))
                {
                    return "Supabase";
                }
            }
            catch
            {
                // Let the default validator handle malformed tokens.
            }
        }
        return JwtBearerDefaults.AuthenticationScheme;
    };
});

builder.Services.AddAuthorization();
#endregion

// 添加SignalR服务（用于低延迟控制器输入）
builder.Services.AddSignalR(options =>
{
    // 配置SignalR选项以优化延迟与隧道稳定性
    options.EnableDetailedErrors = builder.Environment.IsDevelopment();
    options.MaximumReceiveMessageSize = 1024 * 1024; // 1MB
    options.StreamBufferCapacity = 10; // 流缓冲区容量
    options.KeepAliveInterval = TimeSpan.FromSeconds(10);
    options.ClientTimeoutInterval = TimeSpan.FromSeconds(45);
})
.AddJsonProtocol(options =>
{
    // 配置 JSON 序列化选项，使用 camelCase 命名策略（匹配前端）
    options.PayloadSerializerOptions.PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase;
    options.PayloadSerializerOptions.WriteIndented = false;
});

// 提高日志级别，便于握手/串流排查
builder.Logging.SetMinimumLevel(LogLevel.Debug);
builder.Logging.AddConsole();

#region Add Database
var dbConnectionString = builder.Configuration.GetConnectionString("DB");
var dbProvider = builder.Configuration["Database:Provider"];
bool useSqlite = false;
string sqliteDbPath = Path.Combine(localDataDir, "remoteplay.db");

if (string.IsNullOrWhiteSpace(dbConnectionString))
{
    string? GetDatabaseSetting(params string[] keys)
    {
        foreach (var key in keys)
        {
            var value = builder.Configuration[key];
            if (!string.IsNullOrWhiteSpace(value))
            {
                return value;
            }
        }

        return null;
    }

    var dbHost = GetDatabaseSetting("Database:Host", "DB_HOST");
    var dbName = GetDatabaseSetting("Database:Name", "DB_NAME");
    var dbUser = GetDatabaseSetting("Database:User", "DB_USER", "Database:Username", "DB_USERNAME");
    var dbPassword = GetDatabaseSetting("Database:Password", "DB_PASSWORD");
    var dbPortRaw = GetDatabaseSetting("Database:Port", "DB_PORT");

    if (string.Equals(dbProvider, "Sqlite", StringComparison.OrdinalIgnoreCase) ||
        string.IsNullOrWhiteSpace(dbHost) ||
        string.IsNullOrWhiteSpace(dbName) ||
        string.IsNullOrWhiteSpace(dbUser))
    {
        useSqlite = true;
        var customSqlitePath = GetDatabaseSetting("Database:SqlitePath", "SQLITE_PATH");
        if (!string.IsNullOrWhiteSpace(customSqlitePath))
        {
            sqliteDbPath = customSqlitePath;
        }
        dbConnectionString = $"Data Source={sqliteDbPath}";
    }
    else
    {
        var dbPort = 5432;
        if (!string.IsNullOrWhiteSpace(dbPortRaw) && int.TryParse(dbPortRaw, out var parsedPort))
        {
            dbPort = parsedPort;
        }

        var connectionStringBuilder = new NpgsqlConnectionStringBuilder
        {
            Host = dbHost,
            Port = dbPort,
            Database = dbName,
            Username = dbUser,
            Password = dbPassword ?? string.Empty
        };

        dbConnectionString = connectionStringBuilder.ConnectionString;
    }
}
else if (dbConnectionString.Contains("Data Source=", StringComparison.OrdinalIgnoreCase) &&
         !dbConnectionString.Contains("Host=", StringComparison.OrdinalIgnoreCase))
{
    useSqlite = true;
}

if (useSqlite)
{
    builder.Services.AddDbContext<RPContext>(options => options.UseSqlite(dbConnectionString));
}
else
{
    var dataSourceBuilder = new NpgsqlDataSourceBuilder(dbConnectionString);
    dataSourceBuilder.EnableDynamicJson();
    dataSourceBuilder.UseJsonNet(settings: new()
    {
        NullValueHandling = Newtonsoft.Json.NullValueHandling.Ignore
    });
    var _pgdataSource = dataSourceBuilder.Build();
    builder.Services
        .AddDbContext<RPContext>(
        options => options.UseNpgsql(_pgdataSource));
}

#endregion

#region Add Custom Services
// 配置RemotePlay设置
builder.Services.Configure<RemotePlayConfig>(
    builder.Configuration.GetSection("RemotePlay"));

// 配置 WebRTC 相关参数（如端口范围、公网 IP 等）
builder.Services.Configure<WebRTCConfig>(
    builder.Configuration.GetSection("WebRTC"));

// 配置设备状态更新服务
builder.Services.Configure<RemotePlay.Services.Device.DeviceStatusUpdateConfig>(
    builder.Configuration.GetSection("RemotePlay:DeviceStatusUpdate"));

// 注册HttpClient
builder.Services.AddHttpClient();

// 注册核心服务
builder.Services.AddSingleton<RemotePlay.Contracts.Services.IDeviceDiscoveryService, RemotePlay.Services.Device.DeviceDiscoveryService>();
builder.Services.AddScoped<RemotePlay.Contracts.Services.IRegisterService, RemotePlay.Services.Session.RegisterService>();
builder.Services.AddScoped<RemotePlay.Services.RemotePlay.IRemotePlayService, RemotePlay.Services.RemotePlay.RemotePlayService>();
// 会话配置与服务
builder.Services.Configure<RemotePlay.Models.PlayStation.SessionConfig>(o => { });
builder.Services.AddSingleton<RemotePlay.Contracts.Services.ISessionService, RemotePlay.Services.Session.SessionService>();
builder.Services.AddSingleton<RemotePlay.Contracts.Services.IStreamingService, RemotePlay.Services.Streaming.StreamingService>();
builder.Services.AddSingleton<RemotePlay.Contracts.Services.IControllerService, RemotePlay.Services.Controller.ControllerService>();
builder.Services.AddScoped<RemotePlay.Contracts.Services.IDeviceSettingsService, RemotePlay.Services.Device.DeviceSettingsService>();

// 注册Profile相关服务
builder.Services.AddScoped<RemotePlay.Contracts.Services.IOAuthService, RemotePlay.Services.Auth.OAuthService>();
builder.Services.AddScoped<RemotePlay.Contracts.Services.IProfileService, RemotePlay.Services.Profile.ProfileService>();

// 注册认证服务
builder.Services.AddScoped<RemotePlay.Contracts.Services.IAuthService, RemotePlay.Services.Auth.AuthService>();

// 注册WebRTC服务
builder.Services.AddSingleton<RemotePlay.Services.WebRTC.WebRTCSignalingService>();

// 注册延时统计服务
builder.Services.AddSingleton<RemotePlay.Services.Statistics.LatencyStatisticsService>();

// 注册 HLS 清理后台服务
builder.Services.AddHostedService<RemotePlay.Services.Hls.HlsCleanupService>();

// 注册设备状态更新后台服务
builder.Services.AddHostedService<RemotePlay.Services.Device.DeviceStatusUpdateService>();

// ✅ 配置应用程序关闭超时（默认30秒，可通过配置覆盖）
var shutdownTimeoutSeconds = builder.Configuration.GetValue<int>("Application:ShutdownTimeoutSeconds", 30);
builder.Host.ConfigureHostOptions(options =>
{
    options.ShutdownTimeout = TimeSpan.FromSeconds(shutdownTimeoutSeconds);
});
#endregion

var app = builder.Build();

// Initialize local SQLite database schema & enum seeds automatically if SQLite is active
using (var initScope = app.Services.CreateScope())
{
    var initLogger = initScope.ServiceProvider.GetRequiredService<ILoggerFactory>().CreateLogger("DatabaseInit");
    try
    {
        var db = initScope.ServiceProvider.GetRequiredService<RPContext>();
        if (useSqlite)
        {
            db.Database.EnsureCreated();
            initLogger.LogInformation("Local SQLite database ready at {DbPath}", sqliteDbPath);
        }
    }
    catch (Exception dbEx)
    {
        initLogger.LogError(dbEx, "Failed to auto-initialize database");
    }
}

// Configure the HTTP request pipeline.
if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.UseSwaggerUI(options =>
    {
        options.SwaggerEndpoint("/openapi/v1.json", "v1");
    });
}

//app.UseHttpsRedirection();

// Support Private Network Access (PNA) preflight headers for browser access from GitHub Pages -> home PC
app.Use(async (ctx, next) =>
{
    if (ctx.Request.Headers.ContainsKey("Access-Control-Request-Private-Network"))
    {
        ctx.Response.Headers["Access-Control-Allow-Private-Network"] = "true";
    }
    await next();
});

// 配置静态文件选项
var staticFileOptions = new StaticFileOptions
{
    OnPrepareResponse = ctx =>
    {
        var path = ctx.Context.Request.Path.Value ?? "";
        
        // 设置 HLS 文件的 MIME 类型和缓存头
        if (path.EndsWith(".ts", StringComparison.OrdinalIgnoreCase))
        {
            ctx.Context.Response.ContentType = "video/mp2t";
            ctx.Context.Response.Headers.CacheControl = "public, max-age=3600, must-revalidate";
            ctx.Context.Response.Headers["Access-Control-Allow-Origin"] = "*";
        }
        // .m3u8 文件由 HlsPathFixMiddleware 处理
    }
};

// 添加路由中间件
app.UseRouting();

// 使用 CORS 中间件（必须在 UseRouting 之后，UseAuthentication 之前）
app.UseCors("AllowWebClient");

// HLS 路径修复中间件（处理 .m3u8 文件的路径转换）
app.UseMiddleware<RemotePlay.Middleware.HlsPathFixMiddleware>();

app.UseDefaultFiles();
// 静态文件中间件（处理所有静态文件，包括 .ts 文件及前端构建产物）
app.UseStaticFiles(staticFileOptions);

app.UseErrorHandling();

// 认证和授权中间件
app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();

// 映射SignalR Hub（用于低延迟控制器输入）
app.MapHub<ControllerHub>("/hubs/controller");

// 映射SignalR Hub（用于设备状态更新）
app.MapHub<DeviceStatusHub>("/hubs/device-status");

// 映射SignalR Hub（用于流媒体控制）
app.MapHub<StreamingHub>("/hubs/streaming");
app.MapGet("/health", () => Results.Ok(new
{
    status = "ok",
    database = useSqlite ? "sqlite" : "postgres",
    lanIps = GetLocalLanIpv4Addresses()
}));
app.MapGet("/api/system/info", () => Results.Ok(new
{
    success = true,
    data = new
    {
        status = "ok",
        database = useSqlite ? "sqlite" : "postgres",
        lanIps = GetLocalLanIpv4Addresses(),
        machineName = Environment.MachineName
    }
}));

var webRootIndex = Path.Combine(app.Environment.WebRootPath ?? Path.Combine(app.Environment.ContentRootPath, "wwwroot"), "index.html");
if (File.Exists(webRootIndex))
{
    app.MapFallbackToFile("index.html");
}

// ✅ 注册应用程序关闭钩子，确保所有流被正确停止
var lifetime = app.Services.GetRequiredService<IHostApplicationLifetime>();
var loggerFactory = app.Services.GetRequiredService<ILoggerFactory>();
var logger = loggerFactory.CreateLogger<Program>();

lifetime.ApplicationStopping.Register(() =>
{
    logger.LogInformation("Application is shutting down, stopping all active streams...");

    try
    {
        var streamingService = app.Services.GetRequiredService<RemotePlay.Contracts.Services.IStreamingService>();
        if (streamingService is RemotePlay.Services.Streaming.StreamingService service)
        {
            // 在关闭期间停止所有流，最多等待15秒
            // 使用 GetAwaiter().GetResult() 来在同步上下文中等待异步操作
            try
            {
                service.StopAllStreamsAsync(TimeSpan.FromSeconds(15)).GetAwaiter().GetResult();
                logger.LogInformation("All streams stopped successfully");
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Error stopping all streams, continuing shutdown");
            }
        }
    }
    catch (Exception ex)
    {
        logger.LogError(ex, "Error cleaning up streams, continuing shutdown");
    }

    logger.LogInformation("Stream cleanup complete, continuing shutdown");
});

app.Run();
