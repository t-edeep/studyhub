using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace RemotePlay.Models.Context
{
    public partial class RPContext : DbContext
    {
        public RPContext(DbContextOptions<RPContext> options)
            : base(options)
        {
        }
        protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder)
        {
        }

        public virtual DbSet<Models.DB.PlayStation.Device> PSDevices { get; set; } = null!;
        public virtual DbSet<Models.DB.PlayStation.DeviceConfig> DeviceConfigs { get; set; } = null!;
        public virtual DbSet<Models.DB.User> Users { get; set; } = null!;
        public virtual DbSet<Models.DB.Auth.UserDevice> UserDevices { get; set; } = null!;
        public virtual DbSet<Models.DB.Base.Settings> Settings { get; set; } = null!;
        public virtual DbSet<Models.DB.Base.Log> Logs { get; set; } = null!;
        public virtual DbSet<Models.DB.Base.Enum> Enums { get; set; } = null!;
        
        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            var isSqlite = Database.ProviderName?.Contains("Sqlite", StringComparison.OrdinalIgnoreCase) == true;
            var jObjectConverter = new ValueConverter<JObject?, string?>(
                v => v == null ? null : v.ToString(Formatting.None),
                v => string.IsNullOrWhiteSpace(v) ? null : JObject.Parse(v));
            var jObjectComparer = new ValueComparer<JObject?>(
                (l, r) => JToken.DeepEquals(l, r),
                v => v == null ? 0 : v.ToString(Formatting.None).GetHashCode(),
                v => v == null ? null : (JObject)v.DeepClone());

            #region playstation
            modelBuilder.Entity<Models.DB.PlayStation.Device>(entity =>
            {
                entity.ToTable("t_playstation_device");
                if (isSqlite)
                {
                    entity.Property(e => e.RegistData)
                        .HasColumnType("TEXT")
                        .HasConversion(jObjectConverter, jObjectComparer);
                }
            });

            modelBuilder.Entity<Models.DB.PlayStation.DeviceConfig>(entity =>
            {
                entity.ToTable("t_device_config");
                entity.HasIndex(e => new { e.UserId, e.DeviceId, e.ConfigKey }).IsUnique();
                entity.HasOne(d => d.Device)
                    .WithMany()
                    .HasForeignKey(d => d.DeviceId)
                    .OnDelete(DeleteBehavior.Cascade);
                if (isSqlite)
                {
                    entity.Property(e => e.ConfigJson)
                        .HasColumnType("TEXT")
                        .HasConversion(jObjectConverter, jObjectComparer);
                }
            });
            #endregion

            #region user
            modelBuilder.Entity<Models.DB.User>(entity =>
            {
                entity.ToTable("t_user");
                entity.HasIndex(e => e.Username).IsUnique();
                entity.HasIndex(e => e.Email).IsUnique();
            });

            modelBuilder.Entity<Models.DB.Auth.UserDevice>(entity =>
            {
                entity.ToTable("t_user_device");
                entity.HasIndex(e => new { e.UserId, e.DeviceId }).IsUnique();
                entity.HasOne(d => d.User)
                    .WithMany()
                    .HasForeignKey(d => d.UserId)
                    .OnDelete(DeleteBehavior.Cascade);
                entity.HasOne(d => d.Device)
                    .WithMany()
                    .HasForeignKey(d => d.DeviceId)
                    .HasConstraintName("foreign_k_userdevice_k")
                    .OnDelete(DeleteBehavior.Cascade);
            });
            #endregion

            #region base
            modelBuilder.Entity<Models.DB.Base.Settings>(entity =>
            {
                entity.ToTable("t_settings");
                entity.HasIndex(e => e.Key).IsUnique();
                if (isSqlite)
                {
                    entity.Property(e => e.ValueJson)
                        .HasColumnType("TEXT")
                        .HasConversion(jObjectConverter, jObjectComparer);
                }
            });

            modelBuilder.Entity<Models.DB.Base.Log>(entity =>
            {
                entity.ToTable("t_base_log");
                entity.HasIndex(e => e.CreatedAt);
                entity.HasIndex(e => new { e.Level, e.CreatedAt });
                entity.HasIndex(e => e.UserId);
                entity.HasIndex(e => e.DeviceId);
                if (isSqlite)
                {
                    entity.Property(e => e.Properties)
                        .HasColumnType("TEXT")
                        .HasConversion(jObjectConverter, jObjectComparer);
                }
            });

            modelBuilder.Entity<Models.DB.Base.Enum>(entity =>
            {
                entity.ToTable("t_base_enum");
                entity.HasIndex(e => new { e.EnumType, e.EnumKey }).IsUnique();
                entity.HasIndex(e => e.EnumType);
                entity.HasIndex(e => e.SortOrder);
            });
            #endregion

            OnModelCreatingPartial(modelBuilder);
        }

        partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
    }
}
